import type { Cue } from "../features/mining/index.ts";

export function displayedCaption(player: Element, selector: string) {
  return Array.from(player.querySelectorAll(selector), el => el.textContent ?? "")
    .join("").trim();
}

export function liveCaptions() {
  let current: Cue | undefined;
  let previous: Cue | undefined;
  return {
    reset() {
      current = previous = undefined;
    },
    update(text: string, time: number) {
      const before = current;
      if (before?.text === text || (!before && !text)) return { current, previous, finished: false };
      const growing = before && text.startsWith(before.text);
      const finished = !!before && !growing && time - before.start > 0.15;
      if (finished) previous = { ...before, end: time };
      const start = growing ? before.start : time;
      current = text ? { start, end: Math.max(start + 3, time + 0.5), text } : undefined;
      return { current, previous, finished };
    },
  };
}
