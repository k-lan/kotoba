import Foundation
import JavaScriptCore

struct Failure: LocalizedError {
  let errorDescription: String?

  init(_ text: String) {
    errorDescription = text
  }
}

@MainActor final class Core {
  private let context: JSContext
  private let run: JSValue

  init() throws {
    guard let context = JSContext(), let file = Bundle.main.url(forResource: "core", withExtension: "js") else {
      throw Failure("復習の機能を読み込めませんでした。")
    }
    let newId: @convention(block) () -> String = { UUID().uuidString.lowercased() }
    context.setObject(newId, forKeyedSubscript: "newId" as NSString)
    context.evaluateScript(try String(contentsOf: file, encoding: .utf8))
    let run = context.evaluateScript("(name, values) => JSON.stringify(core[name](...JSON.parse(values)))")
    guard let run, context.exception == nil else {
      throw Failure(context.exception?.toString() ?? "復習の機能を読み込めませんでした。")
    }
    self.context = context
    self.run = run
  }

  func call(_ name: String, _ values: [String]) throws -> String? {
    context.exception = nil
    let result = run.call(withArguments: [name, "[" + values.joined(separator: ",") + "]"])
    if let exception = context.exception {
      context.exception = nil
      throw Failure(exception.toString())
    }
    guard let result, result.isString else { return nil }
    return result.toString()
  }

  func encode(_ value: some Encodable) throws -> String {
    String(decoding: try JSONEncoder().encode(value), as: UTF8.self)
  }

  func decode<T: Decodable>(_ text: String?) throws -> T {
    guard let text else { throw Failure("復習の機能から返事がありません。") }
    return try JSONDecoder().decode(T.self, from: Data(text.utf8))
  }
}
