export function play(
  player: HTMLAudioElement,
  file: File | undefined,
  report: (message: string) => void,
) {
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
    player.play().catch((error: unknown) => {
      if (!active) return;
      report(error instanceof DOMException && error.name === "NotAllowedError"
        ? "再生ボタンを押してください。"
        : "再生できませんでした。");
      stop();
    });
    return stop;
  }
  report("音声がありません。");
  return () => {};
}
