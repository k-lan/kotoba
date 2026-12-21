import { animateWave, durationOf } from "./wave.ts";

type Playback = {
  started: () => void;
  wave: HTMLElement | null;
  position: number;
  progress: (fraction: number) => void;
};

export function play(player: HTMLAudioElement, file: File | undefined, report: (message: string) => void, controls?: Playback) {
  if (file) {
    const url = URL.createObjectURL(file);
    player.src = url;
    let active = true;
    let frame = 0;
    let reset: (() => void) | undefined;
    const stop = () => {
      if (!active) return;
      active = false;
      cancelAnimationFrame(frame);
      reset?.();
      player.onended = null;
      player.onloadedmetadata = null;
      player.pause();
      player.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
    if (controls) {
      let length = 0;
      const seek = (duration: number) => {
        if (!active || !Number.isFinite(duration) || duration <= 0) return;
        length = duration;
        if (controls.position > 0) player.currentTime = Math.min(length * controls.position, Math.max(0, length - 0.05));
      };
      player.onloadedmetadata = () => {
        if (Number.isFinite(player.duration)) seek(player.duration);
        else void durationOf(file).then(seek, () => {});
      };
      function draw() {
        if (!active) return;
        if (length) controls?.progress(player.currentTime / length);
        frame = requestAnimationFrame(draw);
      }
      frame = requestAnimationFrame(draw);
    }
    player.onended = () => {
      controls?.progress(1);
      stop();
    };
    player.play().then(() => {
      if (!active) return;
      controls?.started();
      const wave = controls?.wave;
      if (wave?.isConnected) reset = animateWave(wave, player, file);
    }).catch((error: unknown) => {
      if (!active) return;
      report(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "再生ボタンを押してください。"
          : "再生できませんでした。",
      );
      stop();
    });
    return stop;
  }
  report("音声がありません。");
  return () => {};
}

let player: HTMLAudioElement | undefined;
let cancel = () => {};

export function silence() {
  cancel();
}

export function replay(file: File | undefined, report: (text: string) => void, controls?: Playback) {
  silence();
  report("");
  cancel = play((player ??= new Audio()), file, report, controls);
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
