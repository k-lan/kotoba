const step = 1 / 24;
const size = 512;
const edges = [90, 220, 450, 900, 1600, 2600, 3900];
const bands = edges.length - 1;
const floor = 0.08;

function transform(real: Float32Array, imaginary: Float32Array) {
  const n = real.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const r = real[i] ?? 0;
      real[i] = real[j] ?? 0;
      real[j] = r;
    }
  }
  for (let length = 2; length <= n; length <<= 1) {
    const angle = (-2 * Math.PI) / length;
    for (let start = 0; start < n; start += length) {
      for (let k = 0; k < length / 2; k++) {
        const cos = Math.cos(angle * k);
        const sin = Math.sin(angle * k);
        const a = start + k;
        const b = a + length / 2;
        const br = real[b] ?? 0;
        const bi = imaginary[b] ?? 0;
        const tr = br * cos - bi * sin;
        const ti = br * sin + bi * cos;
        const ar = real[a] ?? 0;
        const ai = imaginary[a] ?? 0;
        real[b] = ar - tr;
        imaginary[b] = ai - ti;
        real[a] = ar + tr;
        imaginary[a] = ai + ti;
      }
    }
  }
}

export function spectrum(samples: Float32Array, sampleRate: number) {
  const hop = Math.max(1, Math.round(step * sampleRate));
  const frames = Math.ceil(samples.length / hop);
  const levels = new Float32Array(frames * bands);
  const real = new Float32Array(size);
  const imaginary = new Float32Array(size);
  const peaks = new Float32Array(bands);
  let loudest = 0;
  for (let frame = 0; frame < frames; frame++) {
    const start = frame * hop + (hop >> 1) - (size >> 1);
    imaginary.fill(0);
    for (let i = 0; i < size; i++)
      real[i] = (samples[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1)));
    transform(real, imaginary);
    for (let band = 0; band < bands; band++) {
      const from = Math.max(1, Math.round(((edges[band] ?? 0) * size) / sampleRate));
      const to = Math.min(size >> 1, Math.max(from + 1, Math.round(((edges[band + 1] ?? 0) * size) / sampleRate)));
      let energy = 0;
      for (let bin = from; bin < to; bin++) energy += (real[bin] ?? 0) ** 2 + (imaginary[bin] ?? 0) ** 2;
      const level = Math.sqrt(energy / Math.max(1, to - from)) / (size / 4);
      levels[frame * bands + band] = level;
      peaks[band] = Math.max(peaks[band] ?? 0, level);
      loudest = Math.max(loudest, level);
    }
  }
  if (loudest < 0.002) return levels.fill(0);
  return levels.map((level, i) => {
    const value = Math.sqrt(level / Math.max(peaks[i % bands] ?? 0, loudest * 0.2));
    return value < floor ? 0 : Math.min(1, value);
  });
}

let decoder: OfflineAudioContext | undefined;
const levels = new WeakMap<File, Promise<{ samples: Float32Array; duration: number }>>();

async function decode(file: File) {
  decoder ??= new OfflineAudioContext(1, 1, 8000);
  const audio = await decoder.decodeAudioData(await file.arrayBuffer());
  return { samples: spectrum(audio.getChannelData(0), audio.sampleRate), duration: audio.duration };
}

function analysis(file: File) {
  const data = levels.get(file) ?? decode(file);
  levels.set(file, data);
  return data;
}

export async function durationOf(file: File) {
  return (await analysis(file)).duration;
}

export function animateWave(wave: HTMLElement, player: HTMLAudioElement, file: File) {
  const bars = Array.from(wave.querySelectorAll("span"));
  let stopped = false;
  let frame = 0;
  let last = -1;
  let samples: Float32Array | undefined;
  void analysis(file).then(values => { samples = values.samples; }, () => {});
  function draw() {
    if (stopped || !wave.isConnected) return;
    const index = Math.floor(player.currentTime / step);
    if (samples && last !== index) {
      last = index;
      for (const [i, bar] of bars.entries())
        bar.style.height = 3 + 45 * (samples[index * bands + i] ?? 0) + "px";
    }
    frame = requestAnimationFrame(draw);
  }
  draw();
  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
    for (const bar of bars) bar.style.height = "";
  };
}
