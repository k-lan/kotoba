import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { wordStates, type MarkWord, type WordMark } from "../../contracts.ts";
import { markable, markShortcut, statusNames } from "./marks.ts";
import type { Annotate } from "./model.ts";
import type { Lookup } from "./dictionary.ts";

type Picked<T> = { click: string; cue: T; text: string; anchor: HTMLElement };
const segmenter = new Intl.Segmenter("ja", { granularity: "word" });

export const splitWords: Annotate = text => {
  return Array.from(segmenter.segment(text), part => ({text: part.segment, unknown: false}));
};

function target(node: Element | null) {
  return node?.getAttribute("data-term") || node?.textContent?.trim();
}

function selected(anchor: HTMLElement) {
  const root = anchor.getRootNode();
  const selection = "getSelection" in root && typeof root.getSelection === "function"
    ? root.getSelection() : window.getSelection();
  const range: Selection | null = selection;
  if (!range || range.isCollapsed) return "";
  const row = anchor.closest("[data-caption-text]");
  return row?.contains(range.anchorNode) && row.contains(range.focusNode) ? range.toString().trim() : "";
}

function Meaning({ click, text, anchor, lookup, close, mark, state, pending, errorMessage }: {
  click: string; text: string; anchor: HTMLElement; lookup: Lookup; close: () => void;
  mark: (value: WordMark) => void; state: WordMark["status"] | undefined; pending: boolean; errorMessage: string;
}) {
  const { data, error, isPending } = useQuery({
    networkMode: "always", queryKey: ["dictionary", text, click], queryFn: () => lookup(text), staleTime: Infinity, gcTime: 0, retry: false,
  });
  function mount(node: HTMLDivElement) {
    node.showPopover();
    anchor.dataset["picked"] = "";
    function place() {
      const box = anchor.getBoundingClientRect();
      const x = box.left + (box.width - node.offsetWidth) / 2;
      node.style.left = Math.max(8, Math.min(x, innerWidth - node.offsetWidth - 8)) + "px";
      const y = box.top - node.offsetHeight - 9;
      node.style.top = Math.max(8, y > 8 ? y : Math.min(innerHeight - node.offsetHeight - 8, box.bottom + 9)) + "px";
    }
    const observer = new ResizeObserver(place);
    observer.observe(node);
    place();
    return () => {
      observer.disconnect();
      delete anchor.dataset["picked"];
    };
  }
  const reading = data?.spelling === text ? data.reading : "";
  return <div className="mining-meaning" data-reading={reading} popover="auto" ref={mount}
    onToggle={event => { if (event.newState === "closed") close(); }}>
    <ruby>{data?.spelling ?? text}<rt>{data?.reading}</rt></ruby>
    <div>{isPending ? "…" : error ? "辞書を読み込めませんでした" : data?.meaning ?? "該当なし"}</div>
    {markable(text) && <div className="mining-marks" role="group" aria-label={text + "の状態"}>
      {wordStates.map((status, i) => <button key={status} type="button" disabled={pending}
        aria-pressed={state === status} aria-keyshortcuts={String(i + 1)}
        onClick={() => mark({ word: text, reading, status })}>
        <kbd>{i + 1}</kbd>{statusNames[status]}
      </button>)}
    </div>}
    {errorMessage && <small role="alert">{errorMessage}</small>}
  </div>;
}

export function useMeaning<T>(lookup: Lookup, mark: MarkWord) {
  const [picked, set] = useState<Picked<T>>();
  function clear() {
    set(undefined);
  }
  function inspect(cue: T, anchor: HTMLElement, video?: HTMLVideoElement | null) {
    const text = selected(anchor) || target(anchor.closest("[data-term]"));
    if (!text || !/[\p{L}\p{N}]/u.test(text)) return;
    video?.pause();
    set({ click: crypto.randomUUID(), cue, text, anchor });
  }
  const update = useMutation({ mutationFn: mark, retry: false, scope: { id: "word-mark" } });
  const change = update.variables;
  const failure = update.error?.message ?? "";
  function shortcut(event: KeyboardEvent, container: HTMLElement) {
    const status = markShortcut(event);
    if (!status || event.defaultPrevented || event.composedPath().some(node =>
      node instanceof HTMLElement && (node.isContentEditable || node.matches("input, textarea, select, [role=textbox]")))) return false;
    const open = container.querySelector<HTMLElement>(".mining-meaning:popover-open");
    const word = (open ? picked?.text : target(container.querySelector("[data-term]:hover")))?.trim();
    if (!word || !markable(word)) return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) update.mutate({ word, reading: open?.dataset["reading"] ?? "", status });
    return true;
  }
  const state = update.isSuccess && change?.word === picked?.text ? change?.status : undefined;
  const popup = picked && <Meaning key={picked.click} click={picked.click} text={picked.text} anchor={picked.anchor}
    lookup={lookup} close={clear} mark={update.mutate} state={state} pending={update.isPending}
    errorMessage={change?.word === picked.text ? failure : ""} />;
  const feedback = !picked && change && <span key={update.submittedAt} className="mark-feedback" role="status">
    {change.word} · {update.isPending ? "…" : failure || statusNames[change.status]}
  </span>;
  return { picked, clear, inspect, popup, shortcut, feedback };
}
