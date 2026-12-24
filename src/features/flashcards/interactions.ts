import { covers, tapZones } from "./gestures.ts";

type Inputs = {
  pointer: { current: PointerEvent | undefined };
  editing: boolean;
  saving: boolean;
  shown: boolean;
  flip: () => void;
  rate: (index: number) => void;
  save: () => Promise<void>;
  cancel: () => void;
  undo: () => void;
  back: () => void;
  manualPlay: () => void;
};

export function interactions({ pointer, editing, saving, shown, flip, rate, save, cancel, undo, back, manualPlay }: Inputs) {
  function bind(node: HTMLDivElement | null) {
    const article = node?.querySelector("article");
    if (article)
      tapZones(article, (zone) => {
        if (editing || saving) return;
        if (!shown) flip();
        else rate(zone === "left" ? 0 : 2);
      }, pointer, !shown);
  }
  function outside(event: MouseEvent) {
    if (
      !editing ||
      !(event.target instanceof Element) ||
      event.target.closest("#sentenceEdit,#fields,#play,#desktop," + covers)
    )
      return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void save();
  }
  function key(event: KeyboardEvent) {
    if (
      event.isComposing ||
      event.altKey ||
      event.shiftKey ||
      event.repeat ||
      document.querySelector("#desktop:not([hidden])," + covers)
    )
      return;
    const command = event.metaKey || event.ctrlKey;
    if (editing) {
      if (event.key === "Escape") cancel();
      else if (command && event.key === "Enter") void save();
      else return;
    } else if (saving) return;
    else if (event.key === "Escape" && !event.defaultPrevented) back();
    else if (command && event.key.toLowerCase() === "z") undo();
    else if (command) return;
    else if (event.key === "1") rate(0);
    else if (event.key === "2" || event.key === "3") rate(2);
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
  }
  return { bind, key, outside };
}
