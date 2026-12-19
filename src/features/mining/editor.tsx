import { memo, useCallback, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { timing, validate, type Clip, type Media, type Save, type Selection } from "./model.ts";

function preview(file: File) {
  return (node: HTMLMediaElement | HTMLImageElement | null) => {
    if (!node) return;
    const url = URL.createObjectURL(file);
    node.src = url;
    return () => URL.revokeObjectURL(url);
  };
}

const Preview = memo(function Preview({ media }: { media: Media }) {
  return <>
    <img id="framePreview" ref={preview(media.image)} alt="カードの画像" />
    <audio controls id="audioPreview" ref={preview(media.audio)} />
  </>;
});

function show(dialog: HTMLDialogElement) {
  dialog.showModal();
  dialog.querySelector("textarea")?.focus({ preventScroll: true });
  return () => dialog.close();
}

interface Props {
  selection: Selection | undefined;
  save: Save;
  close: (added?: boolean) => void;
}

const round = (value: number) => Math.round(value * 1000) / 1000;

export function useCards(save: Save) {
  const [editing, edit] = useState<Selection | "manual">();
  const [busy, wait] = useState(false);
  const [status, report] = useState("");
  const pending = useRef<AbortController | null>(null);
  const timer = useRef<number>(0);
  const mount = useCallback(() => () => {
    pending.current?.abort();
    clearTimeout(timer.current);
  }, []);
  function close(added?: boolean) {
    edit(undefined);
    if (added === undefined) return;
    const notice = added ? "カードを保存しました。" : "このカードは保存済みです。";
    report(notice);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => report(value => value === notice ? "" : value), 2500);
  }
  async function mine(selection: Selection, preview = false) {
    if (pending.current || editing) return;
    const { cue, time, source, target } = selection;
    report("");
    if (preview || !cue.text.trim()) return edit(selection);
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    wait(true);
    try {
      const clip = timing(cue, source.duration, time);
      validate(clip, source.duration);
      const media = await source.capture(clip, signal);
      signal.throwIfAborted();
      close(await save({ ja: cue.text.trim(), target, definition: "", ...media }));
    } catch (error) {
      if (!signal.aborted) report(error instanceof Error ? error.message : String(error));
    } finally {
      pending.current = null;
      wait(false);
    }
  }
  const editor = editing && <Editor selection={editing === "manual" ? undefined : editing} save={save} close={close} />;
  return { editing, edit, busy, status, report, mount, mine, editor };
}

export function Editor({ selection, save, close }: Props) {
  const [id] = useState(() => crypto.randomUUID());
  const [text, setText] = useState(selection?.cue.text ?? "");
  const [target, setTarget] = useState(selection?.target ?? "");
  const [definition, define] = useState("");
  const [attachments, attach] = useState<Partial<Media>>({});
  function choose(key: keyof Media, file?: File) {
    const files = { ...attachments };
    if (file) files[key] = file;
    else delete files[key];
    attach(files);
  }
  const [count, extend] = useState(0);
  const next = selection?.following[count];
  const [clip, setClip] = useState<Clip>(() => {
    if (!selection) return { start: 0, end: 0, frame: 0 };
    const { start, end, frame } = timing(selection.cue, selection.source.duration, selection.time);
    return { start: round(start), end: round(end), frame: round(frame) };
  });
  const capture = useQuery({
    queryKey: ["capture", id, clip],
    enabled: !!selection,
    gcTime: 0,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      if (!selection) throw new Error("動画を選択してください。");
      validate(clip, selection.source.duration);
      await new Promise(resolve => window.setTimeout(resolve, 150));
      signal.throwIfAborted();
      return selection.source.capture(clip, signal);
    },
  });
  const write = useMutation({
    mutationFn: () => save({
      ja: text.trim(), target: target.trim(), definition: definition.trim(),
      ...(capture.data ?? attachments),
    }),
    onSuccess: added => close(added),
  });
  const ready = !!text.trim() && (!selection || !!capture.data) && !write.isPending;
  function bounds(start: number, end: number) {
    const frame = clip.frame >= start && clip.frame < end ? clip.frame : (start + end) / 2;
    setClip({ start: round(start), end: round(end), frame: round(frame) });
  }
  function change(key: keyof Clip, value: number) {
    if (key === "frame") setClip({ ...clip, frame: value });
    else bounds(key === "start" ? value : clip.start, key === "end" ? value : clip.end);
  }
  return (
    <dialog id="editor" aria-labelledby="editorTitle" ref={show} onCancel={e => {
      e.preventDefault();
      if (!write.isPending) close();
    }}>
      <form onSubmit={e => {
        e.preventDefault();
        if (ready) write.mutate();
      }} onKeyDown={e => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          e.currentTarget.requestSubmit();
        }
      }}>
        <fieldset disabled={write.isPending}>
          <div className="mine-bar">
            <h2 id="editorTitle">例文カードを作成</h2>
            <button type="button" id="exitEditor" aria-label="閉じる" onClick={() => close()}>×</button>
          </div>
          {selection ? <>
            <div id="clipPreview">
              {capture.data ? <Preview media={capture.data} /> : <p role="status">{capture.error?.message ?? "音声と画像を準備中…"}</p>}
            </div>
            <div className="clip-times">
              {(["start", "end", "frame"] satisfies (keyof Clip)[]).map((key, i) =>
                <label key={key}>{["開始", "終了", "画像"][i]}（秒）
                  <input type="number" step="0.001" required id={"clip-" + key}
                    value={Number.isFinite(clip[key]) ? clip[key] : ""}
                    onChange={e => change(key, e.target.valueAsNumber)} />
                </label>
              )}
            </div>
            <input id="frameSlider" type="range" step="0.001" aria-label="画像を選択"
              min={clip.start || 0} max={(clip.end || 0) - 0.001} value={clip.frame || 0}
              onChange={e => change("frame", e.target.valueAsNumber)} />
            <div className="clip-actions">
              <button type="button" id="padClip" onClick={() =>
                bounds(Math.max(0, clip.start - 0.2), Math.min(selection.source.duration, clip.end + 0.2))}>
                前後に0.2秒追加
              </button>
              {next && <button type="button" id="extendClip" onClick={() => {
                setText(text + "\n" + next.text);
                bounds(clip.start, Math.max(clip.end, next.end));
                extend(count + 1);
              }}>＋ 次の行</button>}
            </div>
          </> : <>
            <label>画像<input type="file" accept="image/jpeg,image/png,image/webp"
              onChange={e => choose("image", e.target.files?.[0])} /></label>
            <label>音声<input type="file" accept="audio/mpeg"
              onChange={e => choose("audio", e.target.files?.[0])} /></label>
          </>}
          <label>例文<textarea id="cardText" rows={3} required value={text} onChange={e => setText(e.target.value)}
            onSelect={e => {
              const node = e.currentTarget;
              const word = text.slice(node.selectionStart, node.selectionEnd).trim();
              if (word && word !== text.trim()) setTarget(word);
            }} /></label>
          <label>対象の単語<input id="cardTarget" value={target} placeholder="例文から選択、または入力"
            onChange={e => setTarget(e.target.value)} /></label>
          <label>語義<textarea id="cardDefinition" value={definition} rows={2} placeholder="任意"
            onChange={e => define(e.target.value)} /></label>
          {write.error && <p role="alert">{write.error.message}</p>}
          <button id="saveCard" className="primary" disabled={!ready} title="⌘ / Ctrl + Enter">
            {write.isPending ? "保存中…" : "カードを保存"}
          </button>
        </fieldset>
      </form>
    </dialog>
  );
}
