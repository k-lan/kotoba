import XCTest

final class ReviewTests: XCTestCase {
  private let sample = "http://localhost:5173"
  private let nowhere = "http://localhost:9"

  override func setUp() {
    continueAfterFailure = false
  }

  @MainActor private func launch(_ server: String, reset: Bool = false) -> XCUIApplication {
    let app = XCUIApplication()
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

  @MainActor private func title(_ app: XCUIApplication, _ due: Int) -> Bool {
    app.navigationBars["残り\(due)枚"].waitForExistence(timeout: 5)
  }

  private func reviewed() async throws -> Int {
    struct Today: Decodable { let reviewed: Int }
    var request = URLRequest(url: URL(string: sample + "/api/today")!)
    request.httpMethod = "POST"
    return try JSONDecoder().decode(Today.self, from: await URLSession.shared.data(for: request).0).reviewed
  }

  @MainActor func testReviewsOfflineAndSyncsLater() async throws {
    var app = launch(sample, reset: true)
    XCTAssertTrue(app.staticTexts["オフラインで復習できます"].waitForExistence(timeout: 30))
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
      fronts += 1
      tap(app)
      XCTAssertTrue(app.staticTexts["sentence"].waitForExistence(timeout: 5))
      if due == 5 || hidden { shot("answer-\(due)") }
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
