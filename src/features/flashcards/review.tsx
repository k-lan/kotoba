import { annotated, type Analysis } from "./language.ts";
import { useWindowKey } from "../../ui.tsx";
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowUUpLeftIcon } from "@phosphor-icons/react/ArrowUUpLeft";
import { CaretLeftIcon } from "@phosphor-icons/react/CaretLeft";
import { ArrowClockwiseIcon } from "@phosphor-icons/react/ArrowClockwise";
import { alignWords, cleanText, definitionParts, editableDefinition } from "./definition.ts";
import { trackPosition } from "./gestures.ts";
import { interactions } from "./interactions.ts";
import { useAttempt } from "./attempt.ts";
import { ReviewMedia } from "./media.tsx";
import { silence } from "./audio.ts";
import { Button, fadeCopies, Placeholder, smoothly } from "../../ui.tsx";
import type { CardFields as Fields } from "../../contracts.ts";

type Lookup = (detail: readonly string[], anchor: HTMLElement) => void;
interface Props {
  note: (Fields & { detail?: string | null; analysis?: string | null }) | undefined;
  audio: File | null | undefined;
  image: File | null | undefined;
  imagePending: boolean;
  audioPending: boolean;
  wordFirst: boolean;
  due: number;
  reviewed: number;
  wake: number | null;
  intervals: string[];
  loading: boolean;
  arriving: boolean;
  saving: boolean;
  canUndo: boolean;
  canEdit: boolean;
  observe: (kind: string, data: object) => void;
  grade: (index: number, elapsed: number, evidence: object) => void;
  remove: ((action: "known" | "reject") => void) | undefined;
  fresh: boolean;
  undo: () => void;
  back: () => void;
  edit: (after: Fields) => Promise<void>;
  lookup: Lookup;
  children: (edit: { begin: () => void; disabled: boolean } | undefined) => ReactNode;
}

function Sentence({
  text,
  tokens,
  lookup,
}: {
  text: string;
  tokens: (string | string[])[] | undefined;
  lookup: Lookup;
}) {
  return alignWords(cleanText(text), tokens).map((part, i) =>
    typeof part === "string" ? (
      part
    ) : (
      <button
        key={i}
        className="inline rounded-inner hover:bg-ink/10 focus-visible:bg-ink/10 active:bg-oak/20"
        onClick={(event) => lookup(part, event.currentTarget)}
      >
        {part[0]}
      </button>
    ),
  );
}

const card = "article:not([data-copy]), footer:not([data-copy])";
const grades = ["もう一度", "難しい", "正解", "簡単"];

export function Review({
  loading,
  arriving,
  note: source,
  audio,
  image,
  imagePending,
  audioPending,
  wordFirst,
  due,
  reviewed,
  wake,
  intervals,
  saving,
  canEdit,
  canUndo,
  observe,
  grade,
  remove,
  fresh,
  undo,
  back,
  edit,
  lookup,
  children,
}: Props) {
  const [submitted, setSubmitted] = useState<{ source: Fields; values: Fields }>();
  const note = submitted && submitted.source === source ? { ...source, ...submitted.values } : source;
  const pointer = useRef<PointerEvent | undefined>(undefined);
  const listening = !wordFirst && !!(audio || audioPending);
  const { wave, slider, progress, seek, timer, attempt, shown, status, mount, manualPlay, flip } =
    useAttempt(!!note, audio, listening, observe);
  const [draft, setDraft] = useState<Fields>();
  const [error, setError] = useState("");
  const { details, analysis, target, definition, sentence, parts } = useMemo(() => {
    const details: (string | string[])[][] = note?.detail ? JSON.parse(note.detail) : [];
    const analysis: Analysis | undefined =
      note?.analysis && (!submitted || submitted.source !== source) ? JSON.parse(note.analysis) : undefined;
    const target = analysis?.target?.[0] ?? note?.target ?? "";
    const definition = analysis?.definition ?? note?.definition ?? "";
    const sentence = annotated(cleanText(note?.ja ?? ""), details[0], analysis);
    return { details, analysis, target, definition, sentence, parts: definitionParts(definition) };
  }, [note, submitted, source]);
  function rate(index: number) {
    if (!shown || saving || draft || !intervals[index]) return;
    fadeCopies(card);
    grade(index, timer.finish(), { ...attempt, ended: Date.now() });
  }
  const inspect: Lookup = (detail, anchor) => {
    attempt.lookups++;
    lookup(detail, anchor);
  };
  function begin() {
    if (!note) return;
    silence();
    setError("");
    smoothly(() => setDraft({
      ja: cleanText(note.ja),
      target: cleanText(target),
      definition: editableDefinition(definition),
    }));
  }
  async function save() {
    if (!draft || !note || saving) return;
    if (!draft.ja.trim()) {
      setError("例文を入力してください。");
      return;
    }
    if (
      draft.ja.trim() === cleanText(note.ja) &&
      draft.target.trim() === cleanText(target) &&
      draft.definition.trim() === editableDefinition(definition)
    ) {
      setDraft(undefined);
      return;
    }
    const field = (key: keyof Fields) =>
      draft[key].trim() === (key === "definition" ? editableDefinition(note[key]) : cleanText(note[key])) ? note[key] : draft[key].trim();
    const values = { ja: field("ja"), target: field("target"), definition: field("definition") };
    setDraft(undefined);
    if (values.ja === note.ja && values.target === note.target && values.definition === note.definition)
      return;
    setSubmitted({ source: note, values });
    try {
      await edit(values);
    } catch (reason) {
      setSubmitted(undefined);
      setDraft(draft);
      setError(reason instanceof Error ? reason.message : "保存できませんでした。");
    }
  }
  const editing = !!draft;
  function turn() {
    if (shown) return;
    fadeCopies(card);
    flip();
  }
  function revert() {
    if (canUndo) fadeCopies(card);
    undo();
  }
  function discard(action: "known" | "reject") {
    fadeCopies(card);
    remove?.(action);
  }
  const { bind, key, outside } = interactions({
    pointer, editing, saving, shown, flip: turn, rate, save, cancel: () => smoothly(() => setDraft(undefined)), undo: revert, back, manualPlay,
  });

  useWindowKey(key);
  const onOutside = useEffectEvent(outside);
  useEffect(function listenForOutsideSave() {
    if (!editing) return;
    const click = (event: MouseEvent) => onOutside(event);
    document.addEventListener("click", click, true);
    return () => document.removeEventListener("click", click, true);
  }, [editing]);
  const seekBar = (
    <div className="relative grid h-11 w-[min(16rem,68vw)] items-center rounded-full has-focus-visible:outline-2 has-focus-visible:outline-oak in-data-scene:h-8 in-data-scene:w-auto in-data-scene:flex-1">
      <input type="range" ref={slider} min={0} max={1000} defaultValue={0} disabled={!audio}
        className="audio-seek peer absolute size-full cursor-pointer touch-none appearance-none opacity-0 [&::-webkit-slider-thumb]:w-px [&::-webkit-slider-thumb]:appearance-none [&::-moz-range-thumb]:w-px"
        aria-label="音声の再生位置"
        onInput={e => progress(e.currentTarget.valueAsNumber / 1000)}
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.focus({ preventScroll: true });
          e.currentTarget.setPointerCapture(e.pointerId);
          silence();
          progress(trackPosition(e.clientX, e.currentTarget.getBoundingClientRect()));
        }}
        onPointerMove={e => {
          if (e.isPrimary && e.currentTarget.hasPointerCapture(e.pointerId))
            progress(trackPosition(e.clientX, e.currentTarget.getBoundingClientRect()));
        }}
        onPointerUp={e => {
          if (e.isPrimary && e.currentTarget.hasPointerCapture(e.pointerId))
            seek(trackPosition(e.clientX, e.currentTarget.getBoundingClientRect()));
        }}
        onPointerCancel={e => { if (e.isPrimary) seek(e.currentTarget.valueAsNumber / 1000); }}
        onKeyDown={e => { if (/^(Arrow|Home|End|Page)/.test(e.key)) silence(); }}
        onKeyUp={e => { if (/^(Arrow|Home|End|Page)/.test(e.key)) seek(e.currentTarget.valueAsNumber / 1000); }}
      />
      <span className="pointer-events-none h-1.5 overflow-hidden rounded-full bg-track in-data-scene:bg-ink/35 motion-safe:transition-transform peer-active:scale-y-125 peer-disabled:skeleton">
        <span className="block h-full w-[var(--played,0%)] rounded-full bg-oak in-data-scene:bg-white" />
      </span>
      {audioPending && <span role="status" className="sr-only">音声を読み込み中…</span>}
    </div>
  );

  return (
    <div className="contents" ref={bind}>
      <header
        className="review-toolbar bg-canvas flex w-full max-w-210 shrink-0 items-center gap-1.5 px-3 py-1.5 text-sm font-medium max-[420px]:gap-1 max-[420px]:px-2 max-[360px]:gap-0.5 max-[360px]:px-1 max-[350px]:[&_button]:w-10 max-[350px]:[&_button]:px-0"
        inert={!!draft || saving}
      >
        <Button
          id="back"
          size="icon"
          onClick={back}
          aria-label="ホームに戻る"
          aria-keyshortcuts="Escape"
        >
          <CaretLeftIcon size={21} weight="bold" />
        </Button>
        <Button
          id="undo"
          size="icon"
          onClick={revert}
          disabled={!canUndo}
          aria-label="直前の操作を取り消す"
        >
          <ArrowUUpLeftIcon size={22} weight="bold" />
        </Button>
        <span
          id="count"
          className="mr-auto rounded-full px-2 py-1 whitespace-nowrap text-subtle tabular-nums max-[420px]:px-1 max-[420px]:text-xs"
        >
          <span className="max-[420px]:sr-only">残り</span>{loading ? <Placeholder text="000" /> : <span className={arriving ? "ui-enter" : ""}>{due}</span>}枚
        </span>
        {children(shown ? { begin, disabled: !canEdit } : undefined)}
      </header>
      {loading && (
        <div className="flex w-full flex-1 flex-col items-center px-[min(5vw,40px)] pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]" role="status" aria-label="読み込み中…">
          {wordFirst ? (
            <span className="my-auto font-card text-[clamp(30px,10vw,54px)] leading-snug"><Placeholder text="確認する" /></span>
          ) : (
            <>
              <div className="my-auto grid justify-items-center gap-2">
                <div className="flex h-14 items-center gap-[5px] text-oak/40">
                  {Array.from({ length: 6 }, (_, i) => <span key={i} className="size-[3px] rounded-full bg-current" />)}
                </div>
                <div className="grid h-11 w-[min(16rem,68vw)] items-center"><span className="skeleton h-1.5" /></div>
              </div>
              <span className="grid size-11 place-items-center"><span className="skeleton size-6" /></span>
            </>
          )}
        </div>
      )}
      <article
        hidden={loading}
        ref={mount}
        aria-label="復習カード"
        aria-keyshortcuts="Space"
        className={`flex min-h-0 w-full flex-1 touch-pan-y flex-col items-center overflow-y-auto overscroll-contain px-[min(5vw,40px)] py-4 [&>*]:shrink-0 ${shown ? "revealed" : "pb-[calc(1rem+env(safe-area-inset-bottom))]"} ${draft ? "editing" : ""}`}
      >
        {!note ? (
          <div id="summary" className="ui-enter m-auto text-center leading-loose">
            <h2 className="font-card text-4xl text-oak">復習完了</h2>
            <p>今日の復習 {reviewed}回</p>
            {wake && (
              <p className="text-subtle">
                次の復習 ·{" "}
                {new Date(wake).toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" })}
              </p>
            )}
          </div>
        ) : (
          <>
            {!shown && listening && (
              <Button id="play" size="icon" variant="ghost" className="ui-enter order-last" onClick={manualPlay} disabled={!audio}
                aria-label="例文を再生" aria-keyshortcuts="R">
                <ArrowClockwiseIcon size={24} />
              </Button>
            )}
            {!shown && !listening && (
              <h1
                id="passage"
                className="ui-enter my-auto max-w-[24em] text-center font-card text-[clamp(30px,10vw,54px)] leading-snug whitespace-pre-line wrap-anywhere"
              >
                {cleanText(target) || cleanText(note.ja)}
              </h1>
            )}
            <div
              hidden={!shown}
              id="context"
              className="ui-enter mt-auto flex w-full flex-col items-center gap-6"
            >
              <ReviewMedia audio={shown ? audio : null} audioPending={audioPending} image={image} imagePending={imagePending} play={manualPlay}>
                {shown && !draft && (audio || audioPending) && seekBar}
              </ReviewMedia>
              {draft ? (
                <textarea
                  autoFocus
                  id="sentenceEdit"
                  aria-label="例文"
                  rows={2}
                  className="field-sizing-content min-h-20 w-full min-w-0 rounded-panel bg-surface p-3 text-xl"
                  value={draft.ja}
                  onChange={(e) => setDraft({ ...draft, ja: e.target.value })}
                />
              ) : (
                <h1
                  id="ja"
                  className="mx-auto max-w-[26em] min-w-0 text-center font-card text-[clamp(24px,3.4vw,40px)] leading-snug whitespace-pre-line wrap-anywhere"
                >
                  <Sentence lookup={inspect} text={note.ja} tokens={sentence} />
                </h1>
              )}
            </div>
            {(audio || audioPending) && !shown && listening && (
              <div className="ui-enter my-auto grid justify-items-center gap-2">
                <div ref={wave} className="flex h-14 items-center gap-[5px] text-oak" role="img" aria-label="聞き取り">
                  {Array.from({ length: 6 }, (_, i) => (
                    <span key={i} className="h-[3px] w-[3px] rounded-full bg-current transition-[height] duration-75 ease-linear" />
                  ))}
                </div>
                {seekBar}
              </div>
            )}
            <div hidden={!shown}
                id="answer"
                className="ui-enter mb-auto w-full max-w-[42rem] font-card wrap-anywhere"
              >
                {(draft || target || definition.length > 0) && (
                  <section className={"mt-8 text-[clamp(17px,2.3vw,22px)] leading-normal" + (draft ? "" : " text-center")}>
                    {draft ? (
                      <div id="fields" className="ui-enter grid gap-3 font-sans text-base">
                        <input
                          id="targetEdit"
                          aria-label="対象の単語"
                          placeholder="対象の単語"
                          className="w-full rounded-panel bg-surface p-3"
                          value={draft.target}
                          onChange={(e) => setDraft({ ...draft, target: e.target.value })}
                        />
                        <textarea
                          id="definitionEdit"
                          aria-label="語義"
                          placeholder="語義"
                          rows={4}
                          className="field-sizing-content min-h-28 w-full rounded-panel bg-surface p-3"
                          value={draft.definition}
                          onChange={(e) => setDraft({ ...draft, definition: e.target.value })}
                        />
                        <div className="flex items-center justify-end gap-3">
                          <span role="status" className="mr-auto text-sm text-subtle">
                            {error}
                          </span>
                          <Button id="cancelEdit" variant="ghost" size="sm" onClick={() => smoothly(() => setDraft(undefined))}>
                            キャンセル
                          </Button>
                          <Button
                            id="doneEdit"
                            variant="default"
                            size="sm"
                            className="px-5"
                            onClick={() => void save()}
                          >
                            完了
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <h2 id="target" className="mb-2 text-[2em] leading-snug text-oak empty:hidden">
                          <Sentence
                            lookup={inspect}
                            text={target}
                            tokens={analysis?.target ? [analysis.target] : details[1]}
                          />
                        </h2>
                        <div id="definition" className="whitespace-pre-line text-ink">
                          {parts.map((part, i) =>
                            typeof part === "string" ? (
                              part
                            ) : (
                              <ruby key={i}>
                                {part.word}
                                <rt>{part.reading}</rt>
                              </ruby>
                            ),
                          )}
                        </div>
                      </>
                    )}
                  </section>
                )}
              </div>
            <p className="mt-3 text-center text-sm text-subtle empty:hidden" role="status" id="status">
              {status}
            </p>
          </>
        )}
      </article>
      {shown && !draft && (
        <footer className="ui-enter flex w-full shrink-0 flex-col items-center gap-2 px-2 pt-2 pb-[max(12px,env(safe-area-inset-bottom))]">
          {remove && (
            <div id="generatedActions" className="flex gap-1">
              {fresh && (
                <Button variant="ghost" size="sm" disabled={saving} onClick={() => discard("known")}>知っている</Button>
              )}
              <Button variant="ghost" size="sm" disabled={saving} onClick={() => discard("reject")}>却下</Button>
            </div>
          )}
          <div
            id="ratings"
            className="flex w-full max-w-120 gap-1.5 max-[360px]:text-sm [&_small]:block [&_small]:font-normal [&_small]:opacity-80"
          >
            {intervals.map((wait, i) => (
              <Button
                key={i}
                variant={i === 2 ? "default" : "secondary"}
                size="none"
                className={"flex-1 shrink flex-col gap-0 rounded-panel py-2" + (i ? "" : " text-danger")}
                disabled={saving}
                aria-keyshortcuts={String(i + 1)}
                onClick={() => rate(i)}
              >
                {grades[i]}
                <small>{wait}</small>
              </Button>
            ))}
          </div>
        </footer>
      )}
    </div>
  );
}
