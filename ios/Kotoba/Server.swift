import Foundation
import Security

@MainActor final class Server {
  enum Trouble: Error {
    case signedOut
    case refused(Int)
  }

  static let cookieName = "__Host-kotoba"
  static let scheme = "fluffest"

  let origin: URL
  let isSample: Bool
  private let session: URLSession
  private(set) var token: String?

  init() {
    var address = "https://fluffest.com"
    var sample = false
    #if DEBUG
    if let other = ProcessInfo.processInfo.environment["KOTOBA_SERVER"] {
      address = other
      sample = true
    }
    #endif
    origin = URL(string: address)!
    isSample = sample
    let settings = URLSessionConfiguration.ephemeral
    settings.httpCookieStorage = nil
    settings.httpShouldSetCookies = false
    settings.timeoutIntervalForRequest = 20
    session = URLSession(configuration: settings)
    token = sample ? "sample" : Keychain.read()
  }

  var isSignedIn: Bool { token != nil }

  func post(_ path: String, query: [URLQueryItem] = [], body: String? = nil) async throws -> Data {
    guard let token else { throw Trouble.signedOut }
    var parts = URLComponents(url: origin.appending(path: path), resolvingAgainstBaseURL: false)!
    if !query.isEmpty { parts.queryItems = query }
    let (data, response) = try await send(parts.url!, body: body, cookie: Self.cookieName + "=" + token)
    if response.statusCode == 401 {
      if self.token == token { forget() }
      throw Trouble.signedOut
    }
    guard response.statusCode < 300 else { throw Trouble.refused(response.statusCode) }
    if let renewed = cookie(Self.cookieName, in: response), self.token != nil { keep(renewed) }
    return data
  }

  func signIn(browse: (URL) async throws -> URL) async throws {
    struct Options: Decodable { let challenge: String }
    let address = origin.appending(path: "auth")
    let (data, response) = try await send(address, body: "{}", cookie: nil)
    guard response.statusCode == 200, let proof = cookie("__Host-proof", in: response) else {
      throw Trouble.refused(response.statusCode)
    }
    let challenge = try JSONDecoder().decode(Options.self, from: data).challenge
    let state = UUID().uuidString.lowercased()
    let page = URL(string: origin.absoluteString + "/phone#" + state + "." + challenge)!
    let answer = try await browse(page)
    guard answer.scheme == Self.scheme, answer.host() == "login", answer.path() == "/" + state,
      let passkey = answer.query(percentEncoded: false)
    else { throw Failure("ログインできませんでした。") }
    let (_, result) = try await send(address, body: "{\"response\":" + passkey + "}", cookie: "__Host-proof=" + proof)
    guard result.statusCode == 200, let value = cookie(Self.cookieName, in: result) else {
      throw Failure("ログインできませんでした。")
    }
    keep(value)
  }

  func signOut() async {
    _ = try? await post("logout")
    forget()
  }

  private func send(_ url: URL, body: String?, cookie: String?) async throws -> (Data, HTTPURLResponse) {
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.httpBody = body.map { Data($0.utf8) }
    request.setValue(origin.absoluteString, forHTTPHeaderField: "Origin")
    if body != nil { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
    if let cookie { request.setValue(cookie, forHTTPHeaderField: "Cookie") }
    let (data, response) = try await session.data(for: request)
    guard let response = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
    return (data, response)
  }

  private func cookie(_ name: String, in response: HTTPURLResponse) -> String? {
    guard let header = response.value(forHTTPHeaderField: "Set-Cookie") else { return nil }
    return HTTPCookie.cookies(withResponseHeaderFields: ["Set-Cookie": header], for: origin)
      .first { $0.name == name && !$0.value.isEmpty }?.value
  }

  private func keep(_ value: String) {
    token = value
    if !isSample { Keychain.write(value) }
  }

  private func forget() {
    token = nil
    if !isSample { Keychain.write(nil) }
  }
}

private enum Keychain {
  private static let item: [CFString: Any] = [
    kSecClass: kSecClassGenericPassword, kSecAttrService: "fluffest.com", kSecAttrAccount: "session",
  ]

  static func read() -> String? {
    var result: CFTypeRef?
    let query = item.merging([kSecReturnData: true]) { $1 }
    guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
    return String(data: data, encoding: .utf8)
  }

  static func write(_ value: String?) {
    SecItemDelete(item as CFDictionary)
    guard let value else { return }
    let added = item.merging([
      kSecValueData: Data(value.utf8), kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
    ]) { $1 }
    SecItemAdd(added as CFDictionary, nil)
  }
}
