import { useCallback, useRef, useState } from "react";
import { openVideo, type LocalVideo } from "./local.ts";

export type Movie = { file: LocalVideo; subtitles: { id: string; file: File } | undefined; time: number };

export const subtitleFile = (file: File) => ({ file, id: crypto.randomUUID() });

export function useOpening(play: (movie: Movie) => void, report: (text: string) => void, attach?: (file: File) => void) {
  const [opening, wait] = useState(false);
  const session = useRef<AbortController | null>(null);
  function cancel() {
    session.current?.abort();
    wait(false);
  }
  const scope = useCallback(() => () => session.current?.abort(), []);
  async function open(files: File[]) {
    const videos = files.filter((f) => /\.mkv$/i.test(f.name));
    const subs = files.filter((f) => /\.(srt|vtt|ass|ssa)$/i.test(f.name));
    const [video] = videos;
    const [subtitles] = subs;
    report("");
    if (videos.length > 1 || subs.length > 1) return report("動画と字幕は1つずつ選択してください。");
    if (!video) {
      if (attach && subtitles) attach(subtitles);
      else report("MKVファイルを選択してください。");
      return;
    }
    cancel();
    const { signal } = session.current = new AbortController();
    wait(true);
    try {
      const file = await openVideo(video, signal);
      play({ file, subtitles: subtitles && subtitleFile(subtitles), time: 0 });
    } catch (e) {
      if (!signal.aborted) report(e instanceof Error ? e.message : String(e));
    } finally {
      if (!signal.aborted) wait(false);
    }
  }
  function choose(input: HTMLInputElement) {
    void open(Array.from(input.files ?? []));
    input.value = "";
  }
  return { opening, open, choose, cancel, scope };
}
