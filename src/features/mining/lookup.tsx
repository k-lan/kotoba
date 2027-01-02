import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { wordStates, type MarkWord, type WordMark } from "../../contracts.ts";
import { markable, markedWord, markShortcut, statusNames } from "./marks.ts";
import { WordCard } from "../../words.tsx";
import { IconButton } from "./captions.tsx";
import type { Lookup } from "./dictionary.ts";

type Picked<T> = { click: string; cue: T; text: string; anchor: HTMLElement };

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

function Meaning({ click, text, anchor, lookup, close, dictionary, mark, state, errorMessage }: {
  click: string; text: string; anchor: HTMLElement; lookup: Lookup; close: () => void; dictionary: (term: string) => void;
  mark: (value: WordMark) => void; state: WordMark["status"] | undefined; errorMessage: string;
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
  const spelling = data?.spelling ?? text;
  return <div className="mining-meaning" data-reading={reading} popover="auto" ref={mount}
    onToggle={event => { if (event.newState === "closed") close(); }}>
    <div className="meaning-body scroll-fade">
    <WordCard word={text} base={spelling === text ? "" : spelling}
      reading={!/^[ぁ-ゖァ-ヺー・]+$/.test(spelling) && data?.reading}
      meaning={isPending ? undefined : data?.meaning ?? null} failed={!!error}
      actions={<IconButton icon="dictionary" label={spelling + "を辞書で調べる"} onClick={() => dictionary(spelling)} />}>
    {markable(text) && <div className="mining-marks" role="group" aria-label={text + "の状態"}>
      {wordStates.map((status, i) => <button key={status} type="button"
        aria-pressed={state === status} aria-keyshortcuts={String(i + 1)}
        onClick={() => mark({ word: text, reading, status })}>
        {statusNames[status]}
      </button>)}
    </div>}
    {errorMessage && <small role="alert">{errorMessage}</small>}
    </WordCard>
    </div>
  </div>;
}

export function useMeaning<T>(lookup: Lookup, mark: MarkWord, openDictionary: (term: string) => void) {
  const [picked, set] = useState<Picked<T>>();
  function clear() {
    set(undefined);
  }
  async function dictionary(term: string) {
    clear();
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
    openDictionary(term);
  }
  function inspect(cue: T, anchor: HTMLElement, video?: HTMLVideoElement | null) {
    const text = selected(anchor) || target(anchor.closest("[data-term]"));
    if (!text || !/[\p{L}\p{N}]/u.test(text)) return;
    video?.pause();
    set({ click: crypto.randomUUID(), cue, text, anchor });
  }
  const client = useQueryClient();
  const mutationKey = ["word-mark"];
  const update = useMutation({
    mutationKey, mutationFn: mark.save, retry: false, networkMode: "always", scope: { id: "word-mark" },
    onMutate: mark.preview,
    onError: (_error, _change, revert) => revert?.(),
    onSettled: () => { if (client.isMutating({ mutationKey }) === 1) mark.refresh(); },
  });
  const change = update.variables;
  const failure = update.error?.message ?? "";
  const held = useRef(false);
  function shortcut(event: KeyboardEvent, container: HTMLElement, choosing = false) {
    const status = markShortcut(event);
    if (!status || event.defaultPrevented || event.composedPath().some(node =>
      node instanceof HTMLElement && (node.isContentEditable || node.matches("input, textarea, select, [role=textbox]")))) return false;
    const open = container.querySelector<HTMLElement>(".mining-meaning:popover-open");
    const pointed = (open ? picked?.text : target(container.querySelector("[data-term]:hover")))?.trim();
    const coloured = choosing ? [] : Array.from(container.querySelectorAll(".subtitle-line [data-unknown]"), node => target(node) ?? "");
    const word = markedWord(status, pointed, coloured);
    if (!event.repeat) held.current = !!word;
    if (!held.current) return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (word && !event.repeat) update.mutate({ word, reading: open?.dataset["reading"] ?? "", status });
    return true;
  }
  const state = !update.isError && change?.word === picked?.text ? change?.status : undefined;
  const popup = picked && <Meaning key={picked.click} click={picked.click} text={picked.text} anchor={picked.anchor}
    lookup={lookup} close={clear} dictionary={term => void dictionary(term)} mark={update.mutate} state={state}
    errorMessage={change?.word === picked.text ? failure : ""} />;
  const feedback = !picked && change && <span key={update.submittedAt + failure} className="mark-feedback" role="status">
    {change.word} · {failure || statusNames[change.status]}
  </span>;
  return { picked, clear, inspect, popup, shortcut, feedback };
}
