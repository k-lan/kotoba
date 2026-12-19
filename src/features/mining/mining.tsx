import { useCallback, useRef, useState } from "react";
import { FilmSlateIcon, CaretLeftIcon } from "@phosphor-icons/react";
import { Editor } from "./editor.tsx";
import { Player } from "./player.tsx";
import { openFile, type LocalFile } from "./local.ts";
import type { Annotate, Save, Selection } from "./model.ts";

interface Props {
  annotate: Annotate | undefined;
  save: Save;
  back: () => void;
}

export function Mining({ annotate, save, back }: Props) {
  const [movie, setMovie] = useState<{ name: string; file: LocalFile }>();
  const [external, setExternal] = useState<{ id: string; file: File }>();
  function attach(file?: File) {
    setExternal(file && { file, id: crypto.randomUUID() });
  }
  const [editing, edit] = useState<Selection | "manual">();
  const [status, report] = useState("");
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

  async function open(files: File[]) {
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
    session.current?.abort();
    session.current = new AbortController();
    const { signal } = session.current;
    wait(true);
    setMovie(undefined);
    try {
      const file = await openFile(video, signal);
      if (signal.aborted) return;
      attach(subs[0]);
      setMovie({ name: video.name, file });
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
  return <div id="mining" ref={mount} onDragOver={e => e.preventDefault()}
    onDrop={e => { e.preventDefault(); if (!editing) void open(Array.from(e.dataTransfer.files)); }}>
    <div className="mine-bar">
      <button id="exitMining" aria-label="ホームへ戻る" onClick={back}><CaretLeftIcon size={18} /></button>
      <h2>{movie?.name ?? "例文を追加"}</h2>
      {movie && <button onClick={() => movieFile.current?.click()}>動画を変更</button>}
    </div>
    <input hidden id="movieFile" ref={movieFile} type="file" multiple accept=".mkv,.srt,.vtt,.ass,.ssa"
      onChange={e => choose(e.currentTarget)} />
    <input hidden id="subtitleFile" ref={subtitleFile} type="file" accept=".srt,.vtt,.ass,.ssa"
      onChange={e => choose(e.currentTarget)} />
    {movie ? <Player key={movie.file.info.id} file={movie.file} external={external}
      annotate={annotate} choose={() => subtitleFile.current?.click()} mine={edit} /> :
      <div id="startMining">
        <button id="chooseMovie" onClick={() => movieFile.current?.click()}>
          <FilmSlateIcon size={42} />
          {opening ? "動画を読み込み中…" : "MKVを開く"}
          <small>動画と字幕をここにドロップ</small>
        </button>
        <p>字幕は後から追加できます（SRT・VTT・ASS）。動画はこのパソコンで処理します。</p>
        {location.hostname === "fluffest.com" && <p>動画を開く前に、パソコンで <code>pnpm mine</code> を起動してください。</p>}
        <button id="writeCard" disabled={opening} onClick={() => edit("manual")}>動画なしでカードを作成</button>
      </div>}
    <p role="status" id="mineStatus">{status}</p>
    {editing && <Editor selection={editing === "manual" ? undefined : editing} save={save} close={added => {
      edit(undefined);
      if (added !== undefined) report(added ? "カードを保存しました。" : "このカードは保存済みです。");
    }} />}
  </div>;
}
