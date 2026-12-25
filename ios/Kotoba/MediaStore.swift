import Foundation

struct MediaStore: Sendable {
  let folder: URL

  init(folder: URL) throws {
    self.folder = folder
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    var place = folder
    try place.setResourceValues(values)
  }

  private static func fileName(_ name: String) -> String {
    name.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-_."))) ?? name
  }

  private func place(_ name: String) -> URL {
    folder.appending(path: Self.fileName(name), directoryHint: .notDirectory)
  }

  func has(_ name: String) -> Bool {
    FileManager.default.fileExists(atPath: place(name).path(percentEncoded: false))
  }

  func file(_ name: String) -> URL? {
    let url = place(name)
    guard let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size > 0 else { return nil }
    return url
  }

  func save(_ data: Data, as name: String) throws {
    try data.write(to: place(name), options: .atomic)
  }

  func keepOnly(_ names: [String]) {
    let kept = Set(names.map(Self.fileName))
    for name in (try? FileManager.default.contentsOfDirectory(atPath: folder.path(percentEncoded: false))) ?? [] where !kept.contains(name) {
      try? FileManager.default.removeItem(at: folder.appending(path: name, directoryHint: .notDirectory))
    }
  }
}
