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

let decoder: OfflineAudioContext | undefined;
const levels = new WeakMap<File, Promise<{ samples: Float32Array; duration: number }>>();

async function decode(file: File) {
  decoder ??= new OfflineAudioContext(1, 1, 8000);
  const audio = await decoder.decodeAudioData(await file.arrayBuffer());
  return { samples: envelope(audio.getChannelData(0), audio.sampleRate), duration: audio.duration };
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
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const bars = Array.from(wave.querySelectorAll("span"));
  const rest = bars.map(bar => bar.style.transform);
  let stopped = false;
  let frame = 0;
  let last = -1;
  let samples: Float32Array | undefined;
  void analysis(file).then(values => { samples = values.samples; }, () => {});
  function draw() {
    if (stopped || !wave.isConnected) return;
    const index = Math.floor(player.currentTime / step);
    if (last !== index) {
      last = index;
      for (const [i, bar] of bars.entries()) {
        const value = samples ? (samples[index + i - 2] ?? 0) : (0.35 + 0.18 * Math.sin(index * 0.65 + i * 1.5));
        bar.style.transform = "scaleY(" + (0.12 + 0.88 * value) + ")";
      }
    }
    frame = requestAnimationFrame(draw);
  }
  draw();
  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
    for (const [i, bar] of bars.entries()) bar.style.transform = rest[i] ?? "";
  };
}
