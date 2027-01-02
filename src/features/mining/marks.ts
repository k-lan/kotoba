import { japaneseText, wordStates, type WordMark } from "../../contracts.ts";

export const statusNames = { UNKNOWN: "未習得", DECK: "学習中", KNOWN: "習得済み", IGNORED: "無視" };

export function markShortcut(event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "isComposing">) {
  if (event.isComposing || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !/^[1-4]$/.test(event.key)) return;
  return wordStates[Number(event.key) - 1];
}

export function markable(text: string) {
  return text.length <= 100 && japaneseText.test(text);
}

export function markedWord(status: WordMark["status"], pointed: string | undefined, coloured: readonly string[]) {
  const [only, ...others] = new Set(coloured);
  const word = pointed || (status === "KNOWN" && !others.length ? only : undefined);
  return word && markable(word) ? word : undefined;
}
