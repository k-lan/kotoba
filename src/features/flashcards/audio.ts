export function play(player: HTMLAudioElement, file: File | undefined, report: (message: string) => void, started?: () => void) {
  if (file) {
    const url = URL.createObjectURL(file);
    player.src = url;
    let active = true;
    const stop = () => {
      if (!active) return;
      active = false;
      player.onended = null;
      player.pause();
      player.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
    player.onended = stop;
    player.play().then(() => { if (active) started?.(); }).catch((error: unknown) => {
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

export function replay(file: File | undefined, report: (text: string) => void, started?: () => void) {
  silence();
  report("");
  cancel = play((player ??= new Audio()), file, report, started);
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
