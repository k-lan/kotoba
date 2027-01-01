const step = 1 / 24;
const edges = [40, 110, 320, 900, 2200, 5500, 11000];
const gains = [0.5, 0.8, 1.2, 1.8, 2, 0.6];
const bands = edges.length - 1;
const floor = 0.05;
const release = 0.6;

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
  const size = 2 ** Math.max(6, Math.ceil(Math.log2(sampleRate * 0.064)));
  const hop = Math.max(1, Math.round(step * sampleRate));
  const frames = Math.ceil(samples.length / hop);
  const levels = new Float32Array(frames * bands);
  const real = new Float32Array(size);
  const imaginary = new Float32Array(size);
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
      const level = (gains[band] ?? 1) * Math.sqrt(energy) / (size / 4);
      levels[frame * bands + band] = level;
      loudest = Math.max(loudest, level);
    }
  }
  if (loudest < 0.002) return levels.fill(0);
  for (let i = 0; i < levels.length; i++) {
    const value = ((levels[i] ?? 0) / loudest) ** 0.7;
    levels[i] = Math.max(value < floor ? 0 : value, (levels[i - bands] ?? 0) * release - 0.01);
  }
  return levels;
}

export function waveform(wave: HTMLElement | null, samples: Float32Array | undefined) {
  if (!wave || !samples) return;
  const bars = Array.from(wave.querySelectorAll("span"));
  return {
    draw(time: number) {
      const index = Math.floor(time / step);
      const part = time / step - index;
      for (const [i, bar] of bars.entries()) {
        const from = samples[index * bands + i] ?? 0;
        const to = samples[(index + 1) * bands + i] ?? 0;
        bar.style.height = 4 + 30 * (from + (to - from) * part) + "px";
      }
    },
    reset() {
      for (const bar of bars) bar.style.removeProperty("height");
    },
  };
}
