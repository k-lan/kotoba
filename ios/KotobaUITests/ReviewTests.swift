import XCTest

final class ReviewTests: XCTestCase {
  private let sample = "http://localhost:5173"
  private let nowhere = "http://localhost:9"

  override func setUp() {
    continueAfterFailure = false
  }

  @MainActor private func launch(_ server: String, reset: Bool = false, arguments: [String] = []) -> XCUIApplication {
    let app = XCUIApplication()
    app.launchArguments = arguments
    app.launchEnvironment["KOTOBA_SERVER"] = server
    if reset { app.launchEnvironment["KOTOBA_RESET"] = "1" }
    app.launch()
    return app
  }

  @MainActor private func shot(_ name: String) {
    let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    picture.name = name
    picture.lifetime = .keepAlways
    add(picture)
  }

  @MainActor private func tap(_ app: XCUIApplication, left: Bool = false) {
    app.coordinate(withNormalizedOffset: CGVector(dx: left ? 0.08 : 0.92, dy: 0.72)).tap()
  }

  @MainActor private func firstSync(_ app: XCUIApplication) -> Bool {
    let ready = app.staticTexts["オフラインで復習できます"]
    let retry = app.buttons["もう一度試す"]
    for _ in 0..<4 {
      if ready.waitForExistence(timeout: 30) { return true }
      if retry.exists { retry.tap() }
    }
    return false
  }

  @MainActor private func title(_ app: XCUIApplication, _ due: Int) -> Bool {
    app.navigationBars["残り\(due)枚"].waitForExistence(timeout: 5)
  }

  @MainActor private func playedToTheEnd(_ app: XCUIApplication) -> Bool {
    let bar = app.descendants(matching: .any).matching(identifier: "音声の再生位置").firstMatch
    let finished = expectation(for: NSPredicate(format: "value == %@", "100%"), evaluatedWith: bar)
    return XCTWaiter().wait(for: [finished], timeout: 15) == .completed
  }

  private func post(_ path: String, _ body: String) async throws {
    var request = URLRequest(url: URL(string: sample + path)!)
    request.httpMethod = "POST"
    request.httpBody = Data(body.utf8)
    let (_, response) = try await URLSession.shared.data(for: request)
    XCTAssertLessThan((response as? HTTPURLResponse)?.statusCode ?? 500, 300)
  }

  @MainActor func testZNewCards() async throws {
    try await post("/api/generated", #"{"action":"switch","on":true}"#)
    let text = #""ja":"申し込みには下の紙を用いてください。","target":"用いる""#
    try await post("/api/edit", "{\"id\":\"gen-sample3\",\"before\":{" + text + #","definition":"もちいる\nto use; to make use of"},"after":{"# + text
      + #","definition":"もちいる\n日本語[にほんご]の説明[せつめい]です。\nto use; to make use of"}}"#)
    let app = launch(sample, reset: true, arguments: ["-appearance", "dark"])
    XCTAssertTrue(app.buttons["復習を始める"].waitForExistence(timeout: 30))
    shot("dark-home")
    app.buttons["復習を始める"].tap()
    var found = false
    for _ in 0..<9 where !found {
      found = app.staticTexts["書き言葉"].waitForExistence(timeout: 2)
      if found { shot("dark-written") }
      tap(app)
      XCTAssertTrue(app.staticTexts["sentence"].waitForExistence(timeout: 5))
      if !found { tap(app) }
    }
    XCTAssertTrue(found)
    XCTAssertTrue(app.buttons["却下"].exists)
    shot("dark-written-answer")
    app.buttons["知っている"].tap()
    XCTAssertTrue(app.buttons["知っている"].waitForNonExistence(timeout: 5))
    app.buttons["直前の操作を取り消す"].tap()
    XCTAssertTrue(app.staticTexts["書き言葉"].waitForExistence(timeout: 5))
    for choice in ["キャンセル", "削除して未習得にする"] {
      if !app.staticTexts["sentence"].exists { tap(app) }
      XCTAssertTrue(app.staticTexts["sentence"].waitForExistence(timeout: 5))
      app.buttons["メニュー"].tap()
      app.buttons["カードを削除"].tap()
      let alert = app.alerts["カードを削除しますか？"]
      XCTAssertTrue(alert.waitForExistence(timeout: 5))
      if choice == "キャンセル" { shot("dark-delete") }
      alert.buttons[choice].tap()
      XCTAssertTrue(alert.waitForNonExistence(timeout: 5))
      XCTAssertEqual(app.buttons["却下"].exists, choice == "キャンセル")
    }
    app.buttons["直前の操作を取り消す"].tap()
    XCTAssertTrue(app.staticTexts["書き言葉"].waitForExistence(timeout: 5))
    var meanings = false
    for _ in 0..<9 where !meanings {
      tap(app)
      XCTAssertTrue(app.staticTexts["sentence"].waitForExistence(timeout: 5))
      meanings = app.descendants(matching: .any)["kanji"].exists
      if meanings { shot("dark-kanji") } else { tap(app) }
    }
    XCTAssertTrue(meanings)
  }

  private func reviewed() async throws -> Int {
    struct Today: Decodable { let reviewed: Int }
    var request = URLRequest(url: URL(string: sample + "/api/today")!)
    request.httpMethod = "POST"
    return try JSONDecoder().decode(Today.self, from: await URLSession.shared.data(for: request).0).reviewed
  }

  @MainActor func testReviewsOfflineAndSyncsLater() async throws {
    var app = launch(sample, reset: true)
    XCTAssertTrue(firstSync(app))
    shot("home")
    let before = try await reviewed()

    app.terminate()
    app = launch(nowhere)
    XCTAssertTrue(app.staticTexts["オフライン"].waitForExistence(timeout: 30))
    app.buttons["復習を始める"].tap()
    XCTAssertTrue(title(app, 5))

    var fronts = 0
    for due in stride(from: 5, to: 0, by: -1) {
      XCTAssertTrue(title(app, due))
      let hidden = app.otherElements["listening"].exists
      if fronts == 0 || hidden { shot(hidden ? "front-listening-\(due)" : "front-text-\(due)") }
      if hidden { XCTAssertTrue(playedToTheEnd(app)) }
      fronts += 1
      tap(app)
      XCTAssertTrue(app.staticTexts["sentence"].waitForExistence(timeout: 5))
      if due == 5 || hidden {
        shot("answer-\(due)")
        if hidden { XCTAssertTrue(playedToTheEnd(app)) }
      }
      if due == 4 {
        tap(app, left: true)
        XCTAssertTrue(title(app, 3))
        app.buttons["直前の操作を取り消す"].tap()
        XCTAssertTrue(title(app, 4))
        tap(app)
        XCTAssertTrue(app.staticTexts["sentence"].waitForExistence(timeout: 5))
      }
      tap(app, left: due == 2)
    }
    XCTAssertTrue(app.staticTexts["復習完了"].waitForExistence(timeout: 5))
    shot("finished")
    let offline = try await reviewed()
    XCTAssertEqual(offline, before)

    app.terminate()
    app = launch(nowhere)
    XCTAssertTrue(app.staticTexts["未送信 5件"].waitForExistence(timeout: 30))
    shot("offline-unsent")

    app.terminate()
    app = launch(sample)
    XCTAssertTrue(app.staticTexts["今日の復習 \(before + 5)回"].waitForExistence(timeout: 30))
    XCTAssertTrue(app.staticTexts["未送信 5件"].waitForNonExistence(timeout: 30))
    let after = try await reviewed()
    XCTAssertEqual(after, before + 5)
    shot("synced")
  }
}
