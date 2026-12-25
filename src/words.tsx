import { createContext, useContext, useEffect, useEffectEvent, useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { arrange, japaneseText, moraOf, overlay, type Furigana, type WordDetail, type WordPiece } from "./contracts.ts";
import { wordButton } from "./ui.tsx";

type Meaning = { written: string; reading: string; meaning: string };
export type OpenWord = (detail: WordDetail, anchor: HTMLElement, range?: Range) => void;
type Words = {
  open: OpenWord;
  read: (text: string) => Promise<WordPiece[]>;
  find: (text: string, reading?: string) => Promise<Meaning | null>;
};

export function PitchLine({ reading, drop }: { reading: string; drop: number }) {
  return (
    <span>
      {moraOf(reading).map((part, i) => {
        const high = drop === 1 ? i === 0 : i > 0 && (!drop || i < drop);
        return <span key={i} className={high ? "border-t-2 border-oak" : "border-b-2 border-oak/50"}>{part}</span>;
      })}
    </span>
  );
}

const longestPhrase = 20;
const WordContext = createContext<Words | null>(null);

function chosen(selection: Selection | null) {
  if (!selection || selection.isCollapsed || !selection.rangeCount || document.activeElement?.matches("input, textarea")) return;
  const range = selection.getRangeAt(0).cloneRange();
  const { commonAncestorContainer: node } = range;
  const element = node instanceof HTMLElement ? node : node.parentElement;
  if (!element || element.closest('[data-slot="word-popover"], [data-caption-text], [contenteditable]')) return;
  const copy = range.cloneContents();
  for (const reading of copy.querySelectorAll("rt, rp")) reading.remove();
  const text = copy.textContent.trim();
  if (!text || text.length > 100 || !japaneseText.test(text)) return;
  return { text, element, range };
}

export function WordProvider({ open, read, find, children }: Words & { children: ReactNode }) {
  const latest = useRef(0);
  async function describe(text: string) {
    const word = await find(text);
    if (word) return [text, word.reading, "", "", "", word.written === text ? "" : word.written];
    const [only, ...others] = (await read(text)).flatMap((piece) => piece.detail ? [piece.detail] : []);
    return others.length ? undefined : only;
  }
  const inspect = useEffectEvent(async () => {
    const request = ++latest.current;
    const selected = chosen(getSelection());
    if (!selected) return;
    const { text, element, range } = selected;
    const detail = await describe(text).catch(() => undefined);
    if (request !== latest.current || (!detail && text.length > longestPhrase)) return;
    open(detail ?? [text], element, range);
  });
  useEffect(function listenForSelection() {
    let timer = 0;
    let held = false;
    let changed = false;
    function settle() {
      clearTimeout(timer);
      if (held || !changed) return;
      timer = window.setTimeout(() => {
        changed = false;
        void inspect();
      }, 300);
    }
    function change() {
      changed = true;
      latest.current++;
      settle();
    }
    function press() {
      held = true;
      clearTimeout(timer);
    }
    function release() {
      held = false;
      settle();
    }
    document.addEventListener("selectionchange", change);
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("pointerup", release, true);
    document.addEventListener("pointercancel", release, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", change);
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("pointerup", release, true);
      document.removeEventListener("pointercancel", release, true);
    };
  }, []);
  return <WordContext value={{ open, read, find }}>{children}</WordContext>;
}

export function WordLink({ detail, children }: { detail: WordDetail; children: ReactNode }) {
  const words = useContext(WordContext);
  if (!words) return children;
  return (
    <span
      role="button"
      tabIndex={0}
      className={"cursor-pointer select-text transition-colors " + wordButton}
      onClick={(event) => {
        if (getSelection()?.isCollapsed !== false) words.open(detail, event.currentTarget);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        words.open(detail, event.currentTarget);
      }}
    >
      {children}
    </span>
  );
}

export function Japanese({ text, known }: { text: string | readonly Furigana[]; known?: readonly WordPiece[] }) {
  const words = useContext(WordContext);
  const furigana = typeof text === "string" ? [{ text }] : text;
  const plain = furigana.map((part) => part.text).join("");
  const { data } = useQuery({
    queryKey: ["sentence", plain],
    enabled: !!words && japaneseText.test(plain),
    queryFn: () => words?.read(plain) ?? [],
    staleTime: Infinity,
    networkMode: "always",
  });
  return arrange(plain, known ? overlay(data ?? [], known) : data, furigana).map(({ detail, parts }, i) => {
    const content = parts.map((part, j) => part.reading ? <ruby key={j}>{part.text}<rt>{part.reading}</rt></ruby> : part.text);
    return detail ? <WordLink key={i} detail={detail}>{content}</WordLink> : content;
  });
}

export function useWordMeaning(term: string, reading: string) {
  const words = useContext(WordContext);
  return useQuery({
    queryKey: ["word-meaning", term, reading],
    enabled: !!words,
    queryFn: () => words?.find(term, reading) ?? null,
    staleTime: Infinity,
    networkMode: "always",
  });
}

export function WordCard({ word, base, reading, note, meaning, failed, actions, children }: {
  word: ReactNode;
  base?: string | undefined;
  reading?: ReactNode;
  note?: ReactNode;
  meaning: string | null | undefined;
  failed: boolean;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="word-card">
      <div className="word-card-head">
        <div className="word-card-text" lang="ja">
          <div className="word-card-word">{word}{base && <span>{base}</span>}</div>
          {reading && <div className="word-card-reading">{reading}</div>}
          {note && <div className="word-card-note">{note}</div>}
        </div>
        {actions && <div className="word-card-actions">{actions}</div>}
      </div>
      <div className="word-card-meaning">
        {failed ? "辞書を読み込めませんでした" : meaning === undefined ? "…" : meaning ?? "該当なし"}
      </div>
      {children}
    </div>
  );
}
