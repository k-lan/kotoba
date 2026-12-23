import type { MarkWord, SplitLines } from "../../contracts.ts";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Sources } from "./sources.tsx";
import { Button } from "../../ui.tsx";
import { useCards } from "./cards.tsx";
import { Player } from "./player.tsx";
import { saveTime, trackTime } from "./time.ts";
import { openVideo, type LocalVideo } from "./local.ts";
import type { Annotate, Save, UndoCreation } from "./model.ts";

interface Props {
  markWord: MarkWord;
  dictionary: (term: string) => void;
  annotate: Annotate | undefined;
  split: SplitLines;
  refine: SplitLines;
  save: Save;
  undo: UndoCreation;
  children: ReactNode;
}

export function Mining({ markWord, dictionary, annotate, split, refine, save, undo, children }: Props) {
  const [movie, setMovie] = useState<LocalVideo>();
  const [external, setExternal] = useState<{ id: string; file: File }>();
  function attach(file?: File) {
    setExternal(file && { file, id: crypto.randomUUID() });
  }
  const { editing, edit, busy, notice, report, mine, editor, chooser } = useCards(save, undo);
  const [opening, wait] = useState(false);
  const session = useRef<AbortController | null>(null);
  const movieFile = useRef<HTMLInputElement>(null);
  const subtitleFile = useRef<HTMLInputElement>(null);
  useEffect(function manageVideoSession() {
    const release = () => session.current?.abort();
    window.addEventListener("pagehide", release);
    return () => {
      window.removeEventListener("pagehide", release);
      release();
    };
  }, []);

  const time = useCallback((node: HTMLElement) => trackTime(node, () => {
    const video = node.parentElement?.querySelector("video");
    return !!video && !video.paused && !video.seeking && video.readyState > 2;
  }, saveTime), []);

  function reset() {
    session.current?.abort();
    wait(false);
    setMovie(undefined);
    attach();
    report("");
  }
  function open(files: File[]) {
    const videos = files.filter((f) => /\.mkv$/i.test(f.name));
    const subs = files.filter((f) => /\.(srt|vtt|ass|ssa)$/i.test(f.name));
    const video = videos[0];
    report("");
    if (videos.length > 1 || subs.length > 1) return report("動画と字幕は1つずつ選択してください。");
    if (!video) {
      if (movie && subs[0]) attach(subs[0]);
      else report("MKVファイルを選択してください。");
      return;
    }
    void load(video, subs[0]);
  }
  async function load(video: File, subtitles?: File) {
    reset();
    session.current = new AbortController();
    const { signal } = session.current;
    wait(true);
    try {
      const file = await openVideo(video, signal);
      if (signal.aborted) return;
      attach(subtitles);
      setMovie(file);
    } catch (e) {
      if (!signal.aborted) report(e instanceof Error ? e.message : String(e));
    } finally {
      if (!signal.aborted) wait(false);
    }
  }
  function choose(input: HTMLInputElement) {
    open(Array.from(input.files ?? []));
    input.value = "";
  }
  return (
    <div
      id="mining"
      aria-busy={busy}
      className="w-full min-h-0 flex-1 scroll-fade overflow-auto px-4 pb-6 sm:px-6"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!busy && !editing && !opening) open(Array.from(e.dataTransfer.files));
      }}
    >
      <span hidden ref={time} data-working={editing || busy ? "" : undefined} />
      <input
        hidden
        id="movieFile"
        ref={movieFile}
        type="file"
        multiple
        accept=".mkv,.srt,.vtt,.ass,.ssa"
        onChange={(e) => choose(e.currentTarget)}
      />
      <input
        hidden
        id="subtitleFile"
        ref={subtitleFile}
        type="file"
        accept=".srt,.vtt,.ass,.ssa"
        onChange={(e) => choose(e.currentTarget)}
      />
      {movie ? (
        <div id="playback">
          <Player
            key={movie.info.id}
            file={movie}
            external={external}
            annotate={annotate}
            split={split}
            refine={refine}
            markWord={markWord}
            dictionary={dictionary}
            busy={busy}
            close={reset}
            report={report}
            choose={() => subtitleFile.current?.click()}
            mine={mine}
          />
        </div>
      ) : opening ? (
        <div className="mx-auto mt-16 flex max-w-xl items-center justify-between gap-3">
          <span className="text-sm" role="status">
            動画と字幕を読み込み中…
          </span>
          <Button onClick={reset}>キャンセル</Button>
        </div>
      ) : (
        <div id="startMining" className="mx-auto max-w-page pt-6 sm:pt-14">
          <Sources
            choose={() => movieFile.current?.click()}
            write={() => edit("manual")}
          />
          {children}
        </div>
      )}
      <p
        role="status"
        id="mineStatus"
        className="mx-auto mt-4 max-w-page text-sm text-subtle empty:hidden"
      >
        {notice}
      </p>
      {editor}
      {chooser}
    </div>
  );
}
