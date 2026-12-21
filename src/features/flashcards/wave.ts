const step = 1 / 24;

export function envelope(samples: Float32Array, sampleRate: number) {
  const span = Math.max(1, Math.round(step * sampleRate));
  const levels = new Float32Array(Math.ceil(samples.length / span));
  let peak = 0.003;
  for (let i = 0; i < levels.length; i++) {
    const start = i * span;
    const end = Math.min(samples.length, start + span);
    let energy = 0;
    for (let j = start; j < end; j++) {
      const sample = samples[j] ?? 0;
      energy += sample * sample;
    }
    const rms = Math.sqrt(energy / (end - start));
    levels[i] = rms;
    peak = Math.max(peak, rms);
  }
  return levels.map(value => Math.sqrt(value / peak));
}

export function waveform(wave: HTMLElement | null, samples: Float32Array | undefined) {
  if (!wave || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const bars = Array.from(wave.querySelectorAll("span"));
  let last = -1;
  return {
    draw(time: number) {
      const index = Math.floor(time / step);
      if (last === index) return;
      last = index;
      for (const [i, bar] of bars.entries()) {
        const value = samples ? (samples[index + i - 2] ?? 0) : (0.35 + 0.18 * Math.sin(index * 0.65 + i * 1.5));
        bar.style.transform = "scaleY(" + (0.12 + 0.88 * value) + ")";
      }
    },
    reset() {
      for (const bar of bars) bar.style.removeProperty("transform");
    },
  };
}
