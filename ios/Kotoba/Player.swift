import AVFoundation
import Accelerate
import Observation

@MainActor @Observable final class Player: NSObject, AVAudioPlayerDelegate {
  private(set) var isLoaded = false
  private(set) var isPlaying = false
  private(set) var hasFinished = false
  private(set) var position = 0.0
  @ObservationIgnored private var player: AVAudioPlayer?
  @ObservationIgnored private var levels: [Float] = []
  @ObservationIgnored private var loading: URL?
  @ObservationIgnored private var following: Task<Void, Never>?

  func load(_ url: URL) -> Bool {
    clear()
    guard let next = try? AVAudioPlayer(contentsOf: url), next.duration > 0 else { return false }
    next.delegate = self
    next.prepareToPlay()
    player = next
    loading = url
    isLoaded = true
    Task {
      let found = await Task.detached { Spectrum.read(url) }.value
      if loading == url { levels = found }
    }
    return true
  }

  func clear() {
    following?.cancel()
    player?.stop()
    player = nil
    loading = nil
    levels = []
    isLoaded = false
    isPlaying = false
    hasFinished = false
    position = 0
  }

  @discardableResult func play(from fraction: Double = 0) -> Bool {
    guard let player else { return false }
    let audio = AVAudioSession.sharedInstance()
    try? audio.setCategory(.playback, mode: .spokenAudio)
    try? audio.setActive(true)
    player.currentTime = min(1, max(0, fraction)) * player.duration
    position = player.currentTime
    hasFinished = false
    isPlaying = player.play()
    follow(player)
    return isPlaying
  }

  func stop() {
    following?.cancel()
    player?.pause()
    isPlaying = false
  }

  private func follow(_ player: AVAudioPlayer) {
    following?.cancel()
    following = Task { [weak self] in
      while !Task.isCancelled, player.isPlaying {
        self?.position = player.currentTime
        try? await Task.sleep(for: .milliseconds(16))
      }
      if !Task.isCancelled { self?.isPlaying = false }
    }
  }

  var fraction: Double {
    guard let player, player.duration > 0 else { return 0 }
    return hasFinished ? 1 : min(1, position / player.duration)
  }

  func level(_ band: Int) -> Double {
    guard isPlaying else { return 0 }
    let index = Int(position / Spectrum.step) * Spectrum.bands + band
    return levels.indices.contains(index) ? Double(levels[index]) : 0
  }

  nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    let finished = ObjectIdentifier(player)
    Task { @MainActor in
      guard let current = self.player, ObjectIdentifier(current) == finished, !current.isPlaying else { return }
      self.isPlaying = false
      self.hasFinished = true
    }
  }
}

enum Spectrum {
  static let step = 1.0 / 24
  static let bands = edges.count - 1
  private static let edges: [Double] = [90, 220, 450, 900, 1600, 2600, 3900]
  private static let floor: Float = 0.08

  static func read(_ url: URL) -> [Float] {
    guard let file = try? AVAudioFile(forReading: url),
      let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)),
      (try? file.read(into: buffer)) != nil, let channel = buffer.floatChannelData?[0]
    else { return [] }
    return measure(Array(UnsafeBufferPointer(start: channel, count: Int(buffer.frameLength))), rate: file.processingFormat.sampleRate)
  }

  static func measure(_ samples: [Float], rate: Double) -> [Float] {
    let power = max(6, Int(log2(rate * 0.064).rounded(.up)))
    let size = 1 << power
    let half = size / 2
    let hop = max(1, Int((step * rate).rounded()))
    let frames = (samples.count + hop - 1) / hop
    guard frames > 0, let transform = vDSP.FFT(log2n: vDSP_Length(power), radix: .radix2, ofType: DSPSplitComplex.self) else { return [] }
    let turns = vDSP.ramp(withInitialValue: Float(0), increment: 2 * Float.pi / Float(size - 1), count: size)
    let window = vDSP.add(0.5, vDSP.multiply(-0.5, vForce.cos(turns)))
    let silence = [Float](repeating: 0, count: size)
    let padded = silence + samples + silence
    let ranges = (0..<bands).map { band in
      let from = max(1, Int((edges[band] * Double(size) / rate).rounded()))
      return from..<min(half, max(from + 1, Int((edges[band + 1] * Double(size) / rate).rounded())))
    }
    var levels = [Float](repeating: 0, count: frames * bands)
    var peaks = [Float](repeating: 0, count: bands)
    var loudest: Float = 0
    var real = [Float](repeating: 0, count: half)
    var imaginary = [Float](repeating: 0, count: half)
    var energy = [Float](repeating: 0, count: half)
    for frame in 0..<frames {
      let start = size + frame * hop + hop / 2 - half
      let part = vDSP.multiply(padded[start..<(start + size)], window)
      real.withUnsafeMutableBufferPointer { r in
        imaginary.withUnsafeMutableBufferPointer { i in
          var split = DSPSplitComplex(realp: r.baseAddress!, imagp: i.baseAddress!)
          part.withUnsafeBytes {
            vDSP_ctoz($0.bindMemory(to: DSPComplex.self).baseAddress!, 2, &split, 1, vDSP_Length(half))
          }
          transform.forward(input: split, output: &split)
          vDSP_zvmags(&split, 1, &energy, 1, vDSP_Length(half))
        }
      }
      for (band, range) in ranges.enumerated() where !range.isEmpty {
        let level = vDSP.mean(energy[range]).squareRoot() / Float(half)
        levels[frame * bands + band] = level
        peaks[band] = max(peaks[band], level)
        loudest = max(loudest, level)
      }
    }
    guard loudest >= 0.002 else { return [Float](repeating: 0, count: levels.count) }
    return levels.enumerated().map { index, level in
      let value = sqrt(level / max(peaks[index % bands], loudest * 0.2))
      return value < floor ? 0 : min(1, value)
    }
  }
}
