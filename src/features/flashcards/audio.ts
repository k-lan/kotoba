import { envelope, waveform } from "./wave.ts";

type Playback = {
  started: () => void;
  wave: { current: HTMLElement | null };
  position: number;
  progress: (fraction: number) => void;
};

type Clip = { buffer: AudioBuffer; levels: Float32Array };
const clips = new WeakMap<File, Promise<Clip>>();
let context: AudioContext | undefined;
let player: HTMLAudioElement | undefined;
let cancel = () => {};

export function prepareAudio() {
  if (typeof AudioContext === "undefined") return;
  try {
    if (!context || context.state === "closed") {
      const session = "audioSession" in navigator && navigator.audioSession;
      if (session && typeof session === "object" && "type" in session) session.type = "playback";
      context = new AudioContext();
    }
    const resumed = context.state === "running" ? undefined : context.resume().catch(() => {});
    return { audio: context, ready: navigator.userActivation?.isActive ? resumed : undefined };
  } catch {
    return;
  }
}

function decode(file: File, audio: AudioContext) {
  const cached = clips.get(file);
  if (cached) return cached;
  const pending = file.arrayBuffer().then(bytes => audio.decodeAudioData(bytes)).then(buffer => ({
    buffer, levels: envelope(buffer.getChannelData(0), buffer.sampleRate),
  }));
  clips.set(file, pending);
  return pending;
}

export function silence() {
  cancel();
  cancel = () => {};
}

export function replay(file: File | undefined, report: (text: string) => void, controls?: Playback) {
  silence();
  if (!file) return report("音声がありません。");
  report("");
  if (controls?.position === 1) return controls.progress(1);
  let active = true;
  let frame = 0;
  let release = () => {};
  let wave: ReturnType<typeof waveform>;
  cancel = () => {
    active = false;
    cancelAnimationFrame(frame);
    release();
    wave?.reset();
  };
  const finish = () => {
    if (!active) return;
    controls?.progress(1);
    silence();
  };
  function animate(clock: { currentTime: number; duration: number }, levels?: Float32Array) {
    if (!active || !controls) return;
    controls.started();
    wave = waveform(controls.wave.current, levels);
    const tick = () => {
      const { currentTime, duration } = clock;
      if (Number.isFinite(duration) && duration > 0) controls.progress(Math.min(1, currentTime / duration));
      wave?.draw(currentTime);
      frame = requestAnimationFrame(tick);
    };
    tick();
  }

  const native = () => {
    if (!active) return;
    const media = player ??= new Audio();
    const url = URL.createObjectURL(file);
    media.src = url;
    media.onended = finish;
    media.onloadedmetadata = () => {
      if (controls?.position && Number.isFinite(media.duration))
        media.currentTime = controls.position * media.duration;
    };
    release = () => {
      media.onended = media.onloadedmetadata = null;
      media.pause();
      media.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
    media.play().then(() => animate(media), (error: unknown) => {
      if (!active) return;
      report(error instanceof DOMException && error.name === "NotAllowedError"
        ? "再生ボタンを押してください。" : "再生できませんでした。");
      silence();
    });
  };

  const playback = controls && prepareAudio();
  if (!playback || !controls) return native();
  const { audio, ready } = playback;
  void Promise.all([decode(file, audio), ready]).then(([{ buffer, levels }]) => {
    if (!active) return;
    if (audio.state !== "running") return native();
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(audio.destination);
    source.onended = finish;
    release = () => {
      source.onended = null;
      source.stop();
      source.disconnect();
    };
    const offset = controls.position * buffer.duration;
    const start = audio.currentTime;
    source.start(start, offset);
    animate({
      duration: buffer.duration,
      get currentTime() { return offset + (audio.currentTime - start); },
    }, levels);
  }, native);
}

export async function pronounce(load: Promise<File | null>, report: (text: string) => void) {
  silence();
  let active = true;
  cancel = () => {
    active = false;
  };
  report("音声を読み込み中…");
  const file = await load.catch(() => null);
  if (active) replay(file ?? undefined, report);
}
