import AVFoundation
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

  @Test func recordingsLoadPlayAndShowBars() async throws {
    let url = URL.temporaryDirectory.appending(path: UUID().uuidString + ".wav")
    let format = try #require(AVAudioFormat(standardFormatWithSampleRate: 24000, channels: 1))
    let buffer = try #require(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 24000))
    buffer.frameLength = 24000
    for i in 0..<24000 { buffer.floatChannelData?[0][i] = Float(0.5 * sin(2 * Double.pi * 440 * Double(i) / 24000)) }
    do {
      let file = try AVAudioFile(forWriting: url, settings: format.settings)
      try file.write(from: buffer)
    }
    #expect(Spectrum.read(url).contains { $0 > 0.5 })
    let player = Player()
    #expect(player.load(url))
    #expect(player.play(from: 0.25))
    #expect(player.fraction >= 0.25)
    try await Task.sleep(for: .milliseconds(300))
    #expect(player.fraction > 0.3)
    for _ in 0..<50 where !player.hasFinished { try await Task.sleep(for: .milliseconds(100)) }
    #expect(player.fraction == 1)
    #expect(player.play())
    #expect(player.fraction < 0.5)
    try await Task.sleep(for: .milliseconds(300))
    #expect(player.isPlaying && player.fraction > 0.05)
    player.clear()
    #expect(!player.isLoaded)
  }

  @Test func theListeningBarsFollowThePitch() {
    let rate = 24000.0
    func loudest(_ pitch: Double) -> Int? {
      let samples = (0..<Int(rate)).map { Float(0.5 * sin(2 * Double.pi * pitch * Double($0) / rate)) }
      let levels = Spectrum.measure(samples, rate: rate)
      #expect(levels.count == 25 * Spectrum.bands)
      let frame = Array(levels[(12 * Spectrum.bands)..<(13 * Spectrum.bands)])
      return frame.firstIndex(of: frame.max() ?? 0)
    }
    #expect(loudest(80) == 0)
    #expect(loudest(600) == 2)
    #expect(loudest(8000) == 5)
    #expect(Spectrum.measure([Float](repeating: 0, count: 24000), rate: rate).allSatisfy { $0 == 0 })
  }
}
