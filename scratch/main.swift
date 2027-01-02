import AppKit
import WebKit

let folder = URL(fileURLWithPath: CommandLine.arguments[1])
let log = folder.appendingPathComponent("log.txt")
func note(_ text: String) {
  let line = ISO8601DateFormatter().string(from: Date()) + " " + text + "\n"
  print(line, terminator: "")
  fflush(stdout)
  if let handle = try? FileHandle(forWritingTo: log) {
    handle.seekToEndOfFile()
    handle.write(Data(line.utf8))
    try? handle.close()
  } else { try? line.write(to: log, atomically: true, encoding: .utf8) }
}

final class Delegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
  var window: NSWindow!
  var web: WKWebView!
  func applicationDidFinishLaunching(_ notification: Notification) {
    let menu = NSMenu()
    let app = NSMenuItem(), edit = NSMenuItem()
    app.submenu = NSMenu()
    app.submenu!.addItem(withTitle: "Quit", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    edit.submenu = NSMenu(title: "Edit")
    edit.submenu!.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    edit.submenu!.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    menu.addItem(app)
    menu.addItem(edit)
    NSApp.mainMenu = menu
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .default()
    config.mediaTypesRequiringUserActionForPlayback = []
    config.preferences.isElementFullscreenEnabled = true
    let safari = Bundle(path: "/Applications/Safari.app")?.infoDictionary?["CFBundleShortVersionString"] as? String ?? "18.0"
    config.applicationNameForUserAgent = "Version/" + safari + " Safari/605.1.15"
    let script = try! String(contentsOf: folder.appendingPathComponent("probe.js"), encoding: .utf8)
    config.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    config.userContentController.add(self, name: "probe")
    web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1230, height: 780), configuration: config)
    web.navigationDelegate = self
    web.uiDelegate = self
    web.isInspectable = true
    window = NSWindow(contentRect: web.frame, styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false)
    window.title = "Netflix test for Kotoba"
    window.contentView = web
    window.center()
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    note("macOS " + ProcessInfo.processInfo.operatingSystemVersionString + ", Safari " + safari)
    web.load(URLRequest(url: URL(string: "https://www.netflix.com/browse")!))
  }
  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    note(String(describing: message.body))
  }
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { note("loaded " + (webView.url?.path ?? "")) }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { note("failed " + error.localizedDescription) }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { note("failed " + error.localizedDescription) }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { note("web process ended") }
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

let delegate = Delegate()
NSApplication.shared.setActivationPolicy(.regular)
NSApplication.shared.delegate = delegate
NSApplication.shared.run()
