import Foundation
import Network
import Observation

@MainActor @Observable final class Library {
  enum Connection {
    case idle, syncing, offline, failed
  }

  private(set) var state: ReviewState
  private(set) var connection = Connection.idle
  private(set) var isSignedIn: Bool
  private(set) var mediaTotal = 0
  private(set) var mediaLeft = 0
  var notice: String?

  @ObservationIgnored private let core: Core
  @ObservationIgnored private let server: Server
  @ObservationIgnored private let store: MediaStore
  @ObservationIgnored private let saved: URL
  @ObservationIgnored private let network = NWPathMonitor()
  @ObservationIgnored private var queued: Bool?
  @ObservationIgnored private var sending: Task<Void, Never>?
  @ObservationIgnored private var downloading: Task<Void, Never>?

  init() throws {
    let files = FileManager.default
    let folder = URL.applicationSupportDirectory.appending(path: "Kotoba", directoryHint: .isDirectory)
    #if DEBUG
    if ProcessInfo.processInfo.environment["KOTOBA_RESET"] != nil { try? files.removeItem(at: folder) }
    #endif
    try files.createDirectory(at: folder, withIntermediateDirectories: true)
    saved = folder.appending(path: "library.json", directoryHint: .notDirectory)
    store = try MediaStore(folder: folder.appending(path: "media", directoryHint: .isDirectory))
    core = try Core()
    server = Server()
    isSignedIn = server.isSignedIn
    if let text = try? String(contentsOf: saved, encoding: .utf8) {
      do {
        try core.open(text)
      } catch {
        let backup = folder.appending(path: "library-unreadable.json", directoryHint: .notDirectory)
        try? files.removeItem(at: backup)
        try? files.moveItem(at: saved, to: backup)
      }
    }
    state = try core.state()
    countMedia()
    network.pathUpdateHandler = { [weak self] path in
      guard path.status == .satisfied else { return }
      Task { @MainActor in self?.reconnected() }
    }
    network.start(queue: .main)
  }

  private func reconnected() {
    if connection == .offline { sync() }
  }

  func refresh() {
    attempt { state = try core.state() }
  }

  private func attempt(_ work: () throws -> Void) {
    do { try work() } catch { notice = error.localizedDescription }
  }

  private func change(_ work: (Core) throws -> Void) {
    attempt {
      try work(core)
      try persist()
      state = try core.state()
    }
  }

  private func persist() throws {
    try Data(try core.save().utf8).write(to: saved, options: .atomic)
  }

  func flip() {
    attempt {
      try core.flip()
      state = try core.state()
    }
  }

  func grade(correct: Bool) {
    change { try $0.grade(correct) }
    if state.due == 0 { sync() } else { sync(library: false) }
  }

  func remove(_ removal: PhoneRemoval) {
    change { try $0.remove(removal) }
    sync()
  }

  func undo() {
    change { try $0.undo() }
    sync(library: false)
  }

  func setWordFirst(_ on: Bool) {
    attempt {
      try core.setWordFirst(on)
      state = try core.state()
    }
  }

  func readInstead() {
    attempt {
      try core.readInstead()
      state = try core.state()
    }
  }

  func resume() { attempt { try core.resume() } }
  func pause() { attempt { try core.pause() } }
  func heard() { attempt { try core.heard() } }
  func replayed(seeking: Bool) { attempt { try core.replayed(seeking) } }

  func sync(library: Bool = true) {
    guard isSignedIn else { return }
    queued = library || queued == true
    guard sending == nil else { return }
    sending = Task {
      while let library = queued {
        queued = nil
        if !library { try? await Task.sleep(for: .seconds(1)) }
        guard await exchange(library: library || queued == true) else {
          queued = nil
          break
        }
      }
      sending = nil
    }
  }

  private func exchange(library: Bool) async -> Bool {
    if connection != .syncing { connection = .syncing }
    var skipped = 0
    defer {
      if skipped > 0 { notice = "別の画面で先に更新されたため、\(skipped)件の操作は反映されませんでした。" }
    }
    do {
      while true {
        let reply = try await server.post("api/phone", body: try core.request(library))
        let receipt = try core.receive(String(decoding: reply, as: UTF8.self))
        skipped += Int(receipt.skipped)
        try persist()
        state = try core.state()
        if receipt.complete { download() }
        if state.unsent == 0 && (receipt.complete || !library) { break }
      }
      connection = .idle
      return true
    } catch {
      attempt { try core.failed() }
      switch error {
      case Server.Trouble.signedOut:
        isSignedIn = server.isSignedIn
        connection = .idle
      case is URLError: connection = .offline
      default: connection = .failed
      }
      return false
    }
  }

  func signIn(browse: (URL) async throws -> URL) async {
    do {
      try await server.signIn(browse: browse)
      isSignedIn = true
      sync()
    } catch is URLError {
      notice = "通信できませんでした。もう一度お試しください。"
    } catch {
      notice = "ログインできませんでした。もう一度お試しください。"
    }
  }

  func signOut() async {
    downloading?.cancel()
    await server.signOut()
    isSignedIn = false
    change { try $0.open("{\"entries\":[],\"sent\":0}") }
    store.keepOnly([])
    countMedia()
  }

  private func countMedia() {
    let names = (try? core.media()) ?? []
    mediaTotal = names.count
    mediaLeft = names.filter { !store.has($0) }.count
  }

  private func download() {
    downloading?.cancel()
    let names = (try? core.media()) ?? []
    store.keepOnly(names)
    let missing = names.filter { !store.has($0) }
    mediaTotal = names.count
    mediaLeft = missing.count
    guard !missing.isEmpty else { return }
    downloading = Task {
      await withTaskGroup(of: Bool.self) { group in
        var waiting = missing.makeIterator()
        for _ in 0..<4 {
          if let name = waiting.next() { group.addTask { await self.fetch(name) } }
        }
        while let saved = await group.next() {
          guard saved, !Task.isCancelled else { break }
          mediaLeft -= 1
          if let name = waiting.next() { group.addTask { await self.fetch(name) } }
        }
        group.cancelAll()
      }
      if !Task.isCancelled { countMedia() }
    }
  }

  private func fetch(_ name: String) async -> Bool {
    if store.has(name) { return true }
    do {
      let data = try await server.post("api/media", query: [URLQueryItem(name: "name", value: name)])
      try store.save(data, as: name)
      return true
    } catch Server.Trouble.refused(404) {
      return (try? store.save(Data(), as: name)) != nil
    } catch {
      return false
    }
  }

  func media(_ name: String) async -> URL? {
    guard !name.isEmpty else { return nil }
    if !store.has(name) { _ = await fetch(name) }
    return store.file(name)
  }
}
