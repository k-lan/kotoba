import { annotated, type Analysis } from "./language.ts";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import {
  ArrowUUpLeftIcon,
  CaretLeftIcon,
  ImageIcon,
  PencilSimpleIcon,
  PlayIcon,
} from "@phosphor-icons/react";
import { alignWords, cleanText, definitionParts } from "./definition.ts";
import { tapZones } from "./gestures.ts";
import { reviewTimer } from "./timer.ts";
import { replay, silence } from "./audio.ts";

type Fields = { ja: string; target: string; definition: string };
type Lookup = (detail: readonly string[], anchor: HTMLElement) => void;
interface Props {
  note: (Fields & { detail?: string | null; analysis?: string | null }) | undefined;
  audio: File | null | undefined;
  image: File | null | undefined;
  imagePending: boolean;
  due: number;
  reviewed: number;
  wake: number | null;
  intervals: string[];
  loading: boolean;
  saving: boolean;
  canUndo: boolean;
  canEdit: boolean;
  observe: (kind: string, data: object) => void;
  grade: (index: number, elapsed: number, evidence: object) => void;
  undo: () => void;
  back: () => void;
  edit: (after: Fields) => Promise<void>;
  lookup: Lookup;
  children: ReactNode;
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
        className="inline rounded-md hover:bg-white/10 focus-visible:bg-white/10 active:bg-emerald-300/20"
        onClick={(event) => lookup(part, event.currentTarget)}
      >
        {part[0]}
      </button>
    ),
  );
}

function attachTimer(timer: ReturnType<typeof reviewTimer>, article: HTMLElement) {
  const active = () =>
    !document.hidden &&
    !article.classList.contains("editing") &&
    !document.querySelector('[role="dialog"],[role="menu"]');
  let ticking = active();
  timer.reset(ticking);
  const update = () => {
    ticking = active();
    timer.update(ticking);
  };
  const observer = new MutationObserver(() => {
    if (ticking !== active()) update();
  });
  observer.observe(document.body, { childList: true });
  observer.observe(article, { attributes: true, attributeFilter: ["class"] });
  const controller = new AbortController();
  for (const event of ["visibilitychange", "pointerdown", "keydown"])
    document.addEventListener(event, update, { capture: true, signal: controller.signal });
  return () => {
    observer.disconnect();
    controller.abort();
  };
}

function imageSource(file: File) {
  return (element: HTMLImageElement) => {
    const url = URL.createObjectURL(file);
    element.src = url;
    return () => URL.revokeObjectURL(url);
  };
}

const icon = "grid size-11 place-items-center rounded-full bg-white/10 backdrop-blur-xl hover:bg-white/20";
const grades = ["もう一度", "難しい", "正解", "簡単"];

export function Review({
  loading,
  note: source,
  audio,
  image,
  imagePending,
  due,
  reviewed,
  wake,
  intervals,
  saving,
  canEdit,
  canUndo,
  observe,
  grade,
  undo,
  back,
  edit,
  lookup,
  children,
}: Props) {
  const [submitted, setSubmitted] = useState<{ source: Fields; values: Fields }>();
  const note = submitted && submitted.source === source ? { ...source, ...submitted.values } : source;
  const [timer] = useState(reviewTimer);
  const [hint, showHint] = useState(false);
  const [attempt] = useState(() => ({
    attempt: crypto.randomUUID(),
    started: Date.now(),
    prompt: audio ? "audio" : image || imagePending ? "image" : "text",
    flipMs: -1,
    hintMs: -1,
    promptReplays: 0,
    answerReplays: 0,
    lookups: 0,
    imageLoaded: false,
  }));
  const [shown, reveal] = useState(false);
  const [status, report] = useState("");
  const [draft, setDraft] = useState<Fields>();
  const [error, setError] = useState("");
  const scene = useMemo(() => (image ? imageSource(image) : undefined), [image]);
  const listening = !shown && !!(audio || image || imagePending);
  const details: (string | string[])[][] = note?.detail ? JSON.parse(note.detail) : [];
  const analysis: Analysis | undefined =
    note?.analysis && (!submitted || submitted.source !== source) ? JSON.parse(note.analysis) : undefined;
  const target = analysis?.target?.[0] ?? note?.target ?? "";
  const definition = analysis?.definition ?? note?.definition ?? "";
  const sentence = annotated(cleanText(note?.ja ?? ""), details[0], analysis);
  const play = useCallback(() => {
    if (audio) replay(audio, report);
  }, [audio]);
  const mount = useCallback(
    (article: HTMLElement) => {
      if (!note) return;
      observe("prompt", { attempt: attempt.attempt, prompt: attempt.prompt });
      const cleanup = attachTimer(timer, article);
      if (!document.hidden) play();
      return () => {
        cleanup();
        silence();
      };
    },
    [timer, play, !!note],
  );

  const hideImage = !shown && audio && !hint;
  function manualPlay() {
    if (shown) attempt.answerReplays++;
    else attempt.promptReplays++;
    play();
  }
  function flip() {
    if (!note || shown) return;
    attempt.flipMs = timer.elapsed();
    observe("flip", { ...attempt });
    reveal(true);
    play();
  }
  function rate(index: number) {
    if (!shown || saving || draft || !intervals[index]) return;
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
    setDraft({
      ja: cleanText(note.ja),
      target: cleanText(target),
      definition: cleanText(definition),
    });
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
      draft.definition.trim() === cleanText(definition)
    ) {
      setDraft(undefined);
      return;
    }
    const field = (key: keyof Fields) =>
      draft[key].trim() === cleanText(note[key]) ? note[key] : draft[key].trim();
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
  function bind(node: HTMLDivElement) {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const article = node.querySelector("article");
    if (article)
      tapZones(article, (zone) => {
        if (draft || saving) return;
        if (zone === "middle") flip();
        else rate(zone === "left" ? 0 : 2);
      });
    document.addEventListener(
      "click",
      (event) => {
        if (
          !draft ||
          !(event.target instanceof Element) ||
          event.target.closest("#sentenceEdit,#fields,#play")
        )
          return;
        event.preventDefault();
        event.stopImmediatePropagation();
        void save();
      },
      { ...options, capture: true },
    );
    window.addEventListener(
      "keydown",
      (event) => {
        if (
          event.isComposing ||
          event.altKey ||
          event.shiftKey ||
          event.repeat ||
          document.querySelector('[role="dialog"],[role="menu"]')
        )
          return;
        const command = event.metaKey || event.ctrlKey;
        if (draft) {
          if (event.key === "Escape") setDraft(undefined);
          else if (command && event.key === "Enter") void save();
          else return;
        } else if (saving) return;
        else if (event.key === "Escape" && !event.defaultPrevented) back();
        else if (command && event.key.toLowerCase() === "z") undo();
        else if (command) return;
        else if (/^[1-4]$/.test(event.key)) rate(Number(event.key) - 1);
        else if (event.key.toLowerCase() === "r") manualPlay();
        else if (event.code === "Space") {
          if (
            (event.target instanceof HTMLButtonElement ||
              (event.target instanceof HTMLElement && event.target.tagName === "SUMMARY")) &&
            event.target.matches(":focus-visible") &&
            event.target.id !== "play"
          )
            return;
          if (shown) rate(2);
          else flip();
        } else return;
        event.preventDefault();
      },
      options,
    );
    return () => controller.abort();
  }

  return (
    <div className="contents" ref={bind}>
      <header
        className="pointer-events-none absolute top-[env(safe-area-inset-top)] z-10 flex w-full max-w-210 shrink-0 [&>*]:pointer-events-auto items-center gap-1.5 px-3 py-1.5 text-sm font-medium max-[420px]:gap-1 max-[420px]:px-2 max-[360px]:gap-0.5 max-[360px]:px-1"
        inert={!!draft || saving}
      >
        <button
          id="back"
          className={icon}
          onClick={back}
          aria-label="ホームに戻る"
          aria-keyshortcuts="Escape"
        >
          <CaretLeftIcon size={21} weight="bold" />
        </button>
        <button
          id="undo"
          className={icon}
          onClick={undo}
          disabled={!canUndo}
          aria-label="直前の評価を取り消す"
        >
          <ArrowUUpLeftIcon size={22} weight="bold" />
        </button>
        <span
          id="count"
          className="mr-auto rounded-full px-2 py-1 whitespace-nowrap text-neutral-300 backdrop-blur-md tabular-nums max-[420px]:px-1 max-[420px]:text-xs"
        >
          <span className="max-[420px]:sr-only">残り</span>{due}枚
        </span>
        {shown && (
          <button id="edit" className={icon} onClick={begin} disabled={!canEdit} aria-label="カードを編集">
            <PencilSimpleIcon size={21} />
          </button>
        )}
        {children}
      </header>
      {loading && <p className="m-auto text-neutral-400">読み込み中…</p>}
      <article
        hidden={loading}
        ref={mount}
        aria-label="復習カード"
        aria-keyshortcuts="Space"
        className={`group flex outline-none min-h-0 w-full flex-1 touch-pan-y flex-col items-center overflow-y-auto overscroll-contain px-[min(5vw,40px)] pt-[calc(4.5rem+env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom))] scroll-pt-20 scroll-pb-24 [&:not(.listening)]:[mask-image:linear-gradient(to_bottom,transparent,black_4rem,black_calc(100%_-_5rem),transparent)] [&>*]:shrink-0 [&.listening]:touch-pinch-zoom [&.listening]:overflow-hidden [&.listening]:pb-[max(6dvh,env(safe-area-inset-bottom))] [&.listening]:select-none [@media(max-height:450px)]:[&.listening]:flex-row [@media(max-height:450px)]:[&.listening]:justify-evenly ${listening ? "listening" : ""} ${shown ? "revealed" : ""} ${draft ? "editing" : ""}`}
      >
        {!note ? (
          <div id="summary" className="m-auto text-center leading-loose">
            <h2 className="text-3xl">復習完了</h2>
            <p>今日の復習 {reviewed}回</p>
            {wake && (
              <p className="text-emerald-200">
                次の復習 ·{" "}
                {new Date(wake).toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" })}
              </p>
            )}
          </div>
        ) : (
          <>
            {!shown && !listening && (
              <h1
                id="passage"
                className="m-auto max-w-[24em] font-serif text-[clamp(21px,3.2vw,31px)] leading-loose whitespace-pre-line wrap-anywhere"
              >
                {cleanText(note.ja)}
              </h1>
            )}
            <div
              id="context"
              className="contents group-[.revealed]:flex group-[.revealed]:w-full group-[.revealed]:flex-col items-center gap-3 md:group-[.revealed]:flex-row md:gap-6"
            >
              <div className="contents group-[.revealed]:relative group-[.revealed]:block group-[.revealed]:shrink-0">
                {hideImage && (imagePending || image) && (
                  <button
                    className={icon}
                    aria-label="画像をヒントにする"
                    onClick={() => {
                      attempt.hintMs = timer.elapsed();
                      showHint(true);
                    }}
                  >
                    <ImageIcon size={22} />
                  </button>
                )}
                {!hideImage && imagePending && (
                  <span
                    role="status"
                    aria-label="画像を読み込み中"
                    className="aspect-video w-[min(48%,180px)] max-h-[25dvh] rounded-xl bg-white/10 motion-safe:animate-pulse group-[.revealed]:max-h-[22dvh] group-[.revealed]:w-[min(64vw,255px)]"
                  />
                )}
                {!hideImage && scene && (
                  <img
                    ref={scene}
                    onLoad={() => {
                      if (!shown) attempt.imageLoaded = true;
                    }}
                    className="max-h-[min(25dvh,max(0px,100%_-_132px))] w-[min(48%,180px)] rounded-xl object-contain group-[.revealed]:max-h-[22dvh] group-[.revealed]:w-auto group-[.revealed]:max-w-[min(64vw,255px)] [@media(max-height:450px)]:group-[.listening]:max-h-[90%]"
                    id="scene"
                    alt=""
                    draggable={false}
                    onError={(e) => {
                      e.currentTarget.hidden = true;
                    }}
                  />
                )}
                {audio && (
                  <button
                    className="mt-auto grid size-20 place-items-center rounded-full bg-white/10 p-5 text-white shadow-lg backdrop-blur-lg hover:bg-white/15 group-[.revealed]:size-11 group-[.revealed]:p-2.5 group-[.revealed]:[:is(img:not([hidden]),span)+&]:absolute group-[.revealed]:[:is(img:not([hidden]),span)+&]:right-2 group-[.revealed]:[:is(img:not([hidden]),span)+&]:bottom-2 group-[.revealed]:[:is(img:not([hidden]),span)+&]:bg-black/45"
                    id="play"
                    onClick={manualPlay}
                    aria-label="例文を再生"
                    aria-keyshortcuts="R"
                  >
                    <PlayIcon weight="fill" className="size-full" />
                  </button>
                )}
              </div>
              {draft ? (
                <textarea
                  autoFocus
                  id="sentenceEdit"
                  aria-label="例文"
                  rows={2}
                  className="field-sizing-content min-h-20 w-full min-w-0 rounded-xl bg-white/10 p-3 font-serif text-xl"
                  value={draft.ja}
                  onChange={(e) => setDraft({ ...draft, ja: e.target.value })}
                />
              ) : (
                shown && (
                  <h1
                    id="ja"
                    className="mx-auto min-w-0 text-center font-serif text-[clamp(24px,3.4vw,34px)] leading-snug whitespace-pre-line wrap-anywhere"
                  >
                    <Sentence lookup={inspect} text={note.ja} tokens={sentence} />
                  </h1>
                )
              )}
            </div>
            {shown && (
              <div
                id="answer"
                className="w-full font-serif wrap-anywhere motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150"
              >
                {(draft || target || definition) && (
                  <section className="mt-4 border-t border-white/10 pt-3 text-[clamp(17px,2.3vw,22px)] leading-normal">
                    {draft ? (
                      <div id="fields" className="grid gap-3 font-sans text-base">
                        <input
                          id="targetEdit"
                          aria-label="対象の単語"
                          placeholder="対象の単語"
                          className="w-full rounded-xl bg-white/10 p-3"
                          value={draft.target}
                          onChange={(e) => setDraft({ ...draft, target: e.target.value })}
                        />
                        <textarea
                          id="definitionEdit"
                          aria-label="語義"
                          placeholder="語義"
                          rows={4}
                          className="field-sizing-content min-h-28 w-full rounded-xl bg-white/10 p-3"
                          value={draft.definition}
                          onChange={(e) => setDraft({ ...draft, definition: e.target.value })}
                        />
                        <div className="flex items-center justify-end gap-3">
                          <span role="status" className="mr-auto text-sm text-neutral-300">
                            {error}
                          </span>
                          <button id="cancelEdit" className="p-2" onClick={() => setDraft(undefined)}>
                            キャンセル
                          </button>
                          <button
                            id="doneEdit"
                            className="rounded-full bg-emerald-200 px-5 py-2 text-emerald-950"
                            onClick={() => void save()}
                          >
                            完了
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <h2 id="target" className="mb-1 text-[1.5em] leading-snug empty:hidden">
                          <Sentence
                            lookup={inspect}
                            text={target}
                            tokens={analysis?.target ? [analysis.target] : details[1]}
                          />
                        </h2>
                        <div id="definition" className="whitespace-pre-line text-neutral-200">
                          {definitionParts(definition).map((part, i) =>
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
            )}
            <p className="mt-3 text-center text-sm text-neutral-400 empty:hidden" role="status" id="status">
              {status}
            </p>
          </>
        )}
      </article>
      {shown && !draft && (
        <footer className="pointer-events-none absolute bottom-0 z-10 flex w-full shrink-0 items-center justify-center [&_button]:pointer-events-auto gap-3 px-4 pt-2 pb-[max(12px,env(safe-area-inset-bottom))]">
          <div
            id="ratings"
            className="flex w-full max-w-120 gap-1.5 [&>button]:flex-1 [&>button]:rounded-2xl [&>button]:bg-neutral-800/80 [&>button]:py-2 [&>button]:font-medium [&>button]:backdrop-blur-md [&>button:first-child]:text-red-300 [&>button:nth-child(3)]:bg-emerald-200 [&>button:nth-child(3)]:text-emerald-950 [&_small]:block [&_small]:font-normal [&_small]:opacity-80"
          >
            {intervals.map((wait, i) => (
              <button key={i} disabled={saving} aria-keyshortcuts={String(i + 1)} onClick={() => rate(i)}>
                {grades[i]}
                <small>{wait}</small>
              </button>
            ))}
          </div>
        </footer>
      )}
    </div>
  );
}
