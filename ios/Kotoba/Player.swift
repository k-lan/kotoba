import AVFoundation
import Accelerate
import Observation

@MainActor @Observable final class Player: NSObject, AVAudioPlayerDelegate {
  private(set) var isLoaded = false
  private(set) var isPlaying = false
  private(set) var hasFinished = false
  @ObservationIgnored private var player: AVAudioPlayer?
  @ObservationIgnored private var levels: [Float] = []
  @ObservationIgnored private var loading: URL?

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
    player?.stop()
    player = nil
    loading = nil
    levels = []
    isLoaded = false
    isPlaying = false
    hasFinished = false
  }

  @discardableResult func play(from fraction: Double = 0) -> Bool {
    guard let player else { return false }
    let audio = AVAudioSession.sharedInstance()
    try? audio.setCategory(.playback, mode: .spokenAudio)
    try? audio.setActive(true)
    player.currentTime = min(1, max(0, fraction)) * player.duration
    hasFinished = false
    isPlaying = player.play()
    return isPlaying
  }

  func stop() {
    player?.pause()
    isPlaying = false
  }

  var fraction: Double {
    guard let player, player.duration > 0 else { return 0 }
    return hasFinished ? 1 : min(1, player.currentTime / player.duration)
  }

  func level(_ band: Int) -> Double {
    guard isPlaying, let player else { return 0 }
    let index = Int(player.currentTime / Spectrum.step) * Spectrum.bands + band
    return levels.indices.contains(index) ? Double(levels[index]) : 0
  }

  nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    let finished = ObjectIdentifier(player)
    Task { @MainActor in
      guard let current = self.player, ObjectIdentifier(current) == finished else { return }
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
    let window = (0..<size).map { Float(0.5 - 0.5 * cos(2 * Double.pi * Double($0) / Double(size - 1))) }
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
      let start = frame * hop + hop / 2 - half
      for i in 0..<half {
        let (even, odd) = (start + 2 * i, start + 2 * i + 1)
        real[i] = samples.indices.contains(even) ? samples[even] * window[2 * i] : 0
        imaginary[i] = samples.indices.contains(odd) ? samples[odd] * window[2 * i + 1] : 0
      }
      real.withUnsafeMutableBufferPointer { r in
        imaginary.withUnsafeMutableBufferPointer { i in
          var split = DSPSplitComplex(realp: r.baseAddress!, imagp: i.baseAddress!)
          transform.forward(input: split, output: &split)
          vDSP_zvmags(&split, 1, &energy, 1, vDSP_Length(half))
        }
      }
      for (band, range) in ranges.enumerated() where !range.isEmpty {
        let level = sqrt(energy[range].reduce(0, +) / Float(range.count)) / Float(size / 2)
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
