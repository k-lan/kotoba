import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Lookup } from "./dictionary.ts";

type Picked<T> = { click: string; cue: T; text: string; anchor: HTMLElement };
const segmenter = new Intl.Segmenter("ja", { granularity: "word" });

export function splitWords(text: string) {
  return Array.from(segmenter.segment(text), part => ({text: part.segment, unknown: false}));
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

function Meaning({ click, text, anchor, lookup, close }: {
  click: string; text: string; anchor: HTMLElement; lookup: Lookup; close: () => void;
}) {
  const { data, error, isPending } = useQuery({
    queryKey: ["dictionary", text, click], queryFn: () => lookup(text), staleTime: Infinity, gcTime: 0, retry: false,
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
  return <div className="mining-meaning" popover="auto" ref={mount}
    onToggle={event => { if (event.newState === "closed") close(); }}>
    <ruby>{data?.spelling ?? text}<rt>{data?.reading}</rt></ruby>
    <div>{isPending ? "…" : error ? "辞書を読み込めませんでした" : data?.meaning ?? "該当なし"}</div>
  </div>;
}

export function useMeaning<T>(lookup: Lookup) {
  const [picked, set] = useState<Picked<T>>();
  function clear() {
    set(undefined);
  }
  function inspect(cue: T, anchor: HTMLElement, video?: HTMLVideoElement | null) {
    const text = selected(anchor) || anchor.closest("[data-term]")?.textContent?.trim();
    if (!text || !/[\p{L}\p{N}]/u.test(text)) return;
    video?.pause();
    set({ click: crypto.randomUUID(), cue, text, anchor });
  }
  const popup = picked && <Meaning click={picked.click} text={picked.text} anchor={picked.anchor} lookup={lookup} close={clear} />;
  return { picked, clear, inspect, popup };
}
