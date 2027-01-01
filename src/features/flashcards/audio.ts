import { spectrum, waveform } from "./wave.ts";

declare const REVIEW_ICON: string;

function showArtwork() {
  if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined" || navigator.mediaSession.metadata) return;
  try {
    const bytes = Uint8Array.from(atob(REVIEW_ICON), char => char.charCodeAt(0));
    const src = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
    navigator.mediaSession.metadata = new MediaMetadata({
      title: "復習",
      artwork: [{ src, sizes: "128x128", type: "image/png" }],
    });
  } catch {
    return;
  }
}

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
let restart: (() => void) | undefined;

export function audioVisibility() {
  if (document.hidden) {
    const interrupted = restart;
    silence();
    restart = interrupted;
    player = undefined;
  } else if (restart) {
    const resume = restart;
    restart = undefined;
    resume();
  } else if (context) {
    prepareAudio();
  }
}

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

function decode(file: File, audio: BaseAudioContext) {
  const cached = clips.get(file);
  if (cached) return cached;
  const pending = file.arrayBuffer().then(bytes => audio.decodeAudioData(bytes)).then(buffer => ({
    buffer, levels: spectrum(buffer.getChannelData(0), buffer.sampleRate),
  }));
  clips.set(file, pending);
  return pending;
}

export function silence() {
  restart = undefined;
  cancel();
  cancel = () => {};
}

export function replay(file: File | undefined, report: (text: string) => void, controls?: Playback) {
  silence();
  if (!file) return report("音声がありません。");
  report("");
  if (controls?.position === 1) return controls.progress(1);
  if (controls) restart = () => replay(file, report, controls);
  let active = true;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let release = () => {};
  let wave: ReturnType<typeof waveform>;
  cancel = () => {
    active = false;
    clearTimeout(watchdog);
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
    showArtwork();
    wave = waveform(controls.wave.current, levels);
    const tick = () => {
      const { currentTime, duration } = clock;
      if (Number.isFinite(duration) && duration > 0) controls.progress(Math.min(1, currentTime / duration));
      wave?.draw(currentTime);
      frame = requestAnimationFrame(tick);
    };
    tick();
  }

  let fallback = false;
  const native = () => {
    if (!active || fallback) return;
    fallback = true;
    clearTimeout(watchdog);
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
    media.play().then(() => {
      animate(media);
      if (!controls || typeof OfflineAudioContext === "undefined") return;
      void decode(file, new OfflineAudioContext(1, 1, 48000)).then(({ levels }) => {
        if (active) wave = waveform(controls.wave.current, levels);
      }, () => {});
    }, (error: unknown) => {
      if (!active) return;
      report(error instanceof DOMException && error.name === "NotAllowedError"
        ? "再生ボタンを押してください。" : "再生できませんでした。");
      silence();
    });
  };

  const playback = controls && prepareAudio();
  if (!playback || !controls) return native();
  const { audio, ready } = playback;
  function recover() {
    if (!active || fallback) return;
    cancelAnimationFrame(frame);
    release();
    wave?.reset();
    if (context === audio) {
      context = undefined;
      void audio.close().catch(() => {});
    }
    native();
  }
  if (ready) watchdog = setTimeout(recover, 750);
  void Promise.all([decode(file, audio), ready]).then(([{ buffer, levels }]) => {
    if (!active || fallback) return;
    clearTimeout(watchdog);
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
    watchdog = setTimeout(() => {
      if (audio.currentTime === start) recover();
    }, 750);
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
