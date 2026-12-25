import Foundation
import Testing
@testable import Kotoba

@MainActor struct CoreTests {
  @Test func theSharedRulesRunOnThePhone() throws {
    let core = try Core()
    let state = try core.state()
    #expect(!state.ready)
    #expect(state.due == 0)
    #expect(try core.request(true) == #"{"events":[],"library":true}"#)
    #expect(throws: (any Error).self) { try core.receive("not JSON") }
    #expect(try core.media().isEmpty)
  }

  @Test func theListeningBarsFollowThePitch() {
    let rate = 8000.0
    func loudest(_ pitch: Double) -> Int? {
      let samples = (0..<Int(rate)).map { Float(0.5 * sin(2 * Double.pi * pitch * Double($0) / rate)) }
      let levels = Spectrum.measure(samples, rate: rate)
      #expect(levels.count == 25 * Spectrum.bands)
      let frame = Array(levels[(12 * Spectrum.bands)..<(13 * Spectrum.bands)])
      return frame.firstIndex(of: frame.max() ?? 0)
    }
    #expect(loudest(150) == 0)
    #expect(loudest(3000) == 5)
    #expect(Spectrum.measure([Float](repeating: 0, count: 8000), rate: rate).allSatisfy { $0 == 0 })
  }
}
