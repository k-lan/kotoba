import { memo, useState, type ComponentType, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Dialog, fileSource } from "../../ui.tsx";
import { timing, validate, type Clip, type Media, type Save, type Selection } from "./model.ts";

const Preview = memo(function Preview({ media: { audio, image } }: { media: Partial<Media> }) {
  return <>
    {image && <img id="framePreview" ref={fileSource(image)} alt="カードの画像" />}
    {audio && <audio controls id="audioPreview" ref={fileSource(audio)} />}
  </>;
});

export type EditorFrame = ComponentType<{ busy: boolean; close: () => void; children: ReactNode }>;

export const EditorDialog: EditorFrame = ({ busy, close, children }) => (
  <Dialog id="editor" busy={busy} close={close} onOpenAutoFocus={e => {
    e.preventDefault();
    document.querySelector<HTMLElement>("#cardText")?.focus({ preventScroll: true });
  }}>
    {children}
  </Dialog>
);

interface Props {
  frame: EditorFrame;
  selection: Selection | undefined;
  save: Save;
  close: (result?: Awaited<ReturnType<Save>>) => void;
}

const round = (value: number) => Math.round(value * 1000) / 1000;

export function Editor({ frame: Frame, selection, save, close }: Props) {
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
    onSuccess: result => close(result),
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
    <Frame busy={write.isPending} close={() => close()}>
      <form id="cardForm" onSubmit={e => {
        e.preventDefault();
        if (ready) write.mutate();
      }} onKeyDown={e => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          e.currentTarget.requestSubmit();
        }
      }}>
        <fieldset disabled={write.isPending}>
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
          <button id="saveCard" className="primary" disabled={!ready}>
            {write.isPending ? "保存中…" : "カードを保存"}
          </button>
        </fieldset>
      </form>
    </Frame>
  );
}
