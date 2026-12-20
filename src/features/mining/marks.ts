import { wordStates } from "../../contracts.ts";

export const statusNames = { UNKNOWN: "未習得", DECK: "学習中", KNOWN: "習得済み", IGNORED: "無視" };

export function markShortcut(event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "isComposing">) {
  if (event.isComposing || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !/^[1-4]$/.test(event.key)) return;
  return wordStates[Number(event.key) - 1];
}

export function markable(text: string) {
  return text.length <= 100 && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
}
