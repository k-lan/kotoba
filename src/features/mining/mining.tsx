import { useCallback, useRef, useState } from "react";
import { FilmSlateIcon, CaretLeftIcon } from "@phosphor-icons/react";
import { youtubeLink } from "./youtube.ts";
import { useCards } from "./editor.tsx";
import { Player } from "./player.tsx";
import { openVideo, type LocalVideo, type Video } from "./local.ts";
import type { Annotate, Save, UndoCreation } from "./model.ts";

interface Props {
  annotate: Annotate | undefined;
  save: Save;
  undo: UndoCreation;
  back: () => void;
}

export function Mining({ annotate, save, undo, back }: Props) {
  const [movie, setMovie] = useState<LocalVideo>();
  const [link, setLink] = useState("");
  const [external, setExternal] = useState<{ id: string; file: File }>();
  function attach(file?: File) {
    setExternal(file && { file, id: crypto.randomUUID() });
  }
  const { editing, edit, busy, notice, shortcuts, report, mount: cards, mine, editor } = useCards(save, undo);
  const [opening, wait] = useState(false);
  const session = useRef<AbortController | null>(null);
  const movieFile = useRef<HTMLInputElement>(null);
  const subtitleFile = useRef<HTMLInputElement>(null);
  const mount = useCallback(() => {
    const release = () => session.current?.abort();
    window.addEventListener("pagehide", release);
    return () => {
      window.removeEventListener("pagehide", release);
      release();
    };
  }, []);

  function reset() {
    session.current?.abort();
    wait(false);
    setMovie(undefined);
    attach();
    report("");
  }
  function open(files: File[]) {
    const videos = files.filter(f => /\.mkv$/i.test(f.name));
    const subs = files.filter(f => /\.(srt|vtt|ass|ssa)$/i.test(f.name));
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
  async function load(video: Video, subtitles?: File) {
    reset();
    session.current = new AbortController();
    const { signal } = session.current;
    wait(true);
    try {
      const file = await openVideo(video, signal);
      if (signal.aborted) return;
      attach(subtitles);
      setMovie(file);
      setLink("");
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
  return <div id="mining" ref={mount} onDragOver={e => e.preventDefault()}
    onDrop={e => { e.preventDefault(); if (!busy && !editing && !opening) open(Array.from(e.dataTransfer.files)); }}>
    <div className="mine-bar">
      <button id="exitMining" aria-label="ホームへ戻る" onClick={back}><CaretLeftIcon size={18} /></button>
      <h2>{movie?.name ?? "例文を追加"}</h2>
      {movie && <button disabled={busy} onClick={reset}>動画を変更</button>}
    </div>
    <input hidden id="movieFile" ref={movieFile} type="file" multiple accept=".mkv,.srt,.vtt,.ass,.ssa"
      onChange={e => choose(e.currentTarget)} />
    <input hidden id="subtitleFile" ref={subtitleFile} type="file" accept=".srt,.vtt,.ass,.ssa"
      onChange={e => choose(e.currentTarget)} />
    {movie ? <Player key={movie.info.id} file={movie} external={external}
      annotate={annotate} choose={() => subtitleFile.current?.click()} mine={mine} /> :
      opening ? <div className="mine-bar mt-5">
        <span className="flex-1 text-sm" role="status">動画と字幕を読み込み中…</span>
        <button onClick={reset}>キャンセル</button>
      </div> : <div id="startMining">
        <button id="chooseMovie" onClick={() => movieFile.current?.click()}>
          <FilmSlateIcon size={42} />
          MKVを開く
          <small>動画と字幕をここにドロップ</small>
        </button>
        {window.kotoba ? <p>字幕ファイル（SRT・VTT・ASS）は後から追加できます。YouTubeは⌘2で開けます。</p> : <>
          <p>YouTubeでは、動画の上にある「字幕とカード」を押すと、そのまま例文を保存できます。Chrome拡張機能が必要です。</p>
          <details>
            <summary>動画全体を一時保存して開く</summary>
            <form id="youtube" onSubmit={e => {
              e.preventDefault();
              const video = youtubeLink(link);
              if (video) void load(video);
              else report("YouTubeの動画リンクを入力してください。");
            }}>
              <label htmlFor="youtubeLink">YouTube</label>
              <div className="mine-bar">
                <input id="youtubeLink" type="text" inputMode="url" autoComplete="off" value={link}
                  onChange={e => setLink(e.target.value)} placeholder="動画のリンクを貼り付け" />
                <button type="submit" disabled={!link.trim()}>開く</button>
              </div>
            </form>
          </details>
          <p>動画はこのパソコンに一時保存します。字幕は後から追加できます（SRT・VTT・ASS）。</p>
        </>}
        {location.hostname === "fluffest.com" && <p>動画を開く前に、パソコンで <code>pnpm mine</code> を起動してください。</p>}
        <button id="writeCard" onClick={() => edit("manual")}>動画なしでカードを作成</button>
      </div>}
    <span hidden ref={shortcuts} />
    <p ref={cards} role="status" id="mineStatus">{notice}</p>
    {editor}
  </div>;
}
