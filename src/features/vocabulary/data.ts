import { api } from "../../contracts.ts";
import { queryOptions } from "@tanstack/react-query";
export type Choice = "include" | "exclude" | null;
export type Word = { id: string; word: string; reading: string; status: string; marked?: number | null; choice?: Choice; detail?: string };

export function label(status: string) {
  switch (status.toUpperCase()) {
    case "DECK":
      return "学習中";
    case "KNOWN":
      return "習得済み";
    case "UNKNOWN":
      return "未習得";
    default:
      return "";
  }
}

export function normalize(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
}

const filler = /^(?:[ぁぃぅぇぉっー々]+|[あえお]{3,}っ?|え[ーえ]+と|うー+ん|あは{2,}っ?|は{3,}っ?|う?ふふっ|うふふ+|ふ{3,}っ?|へ{3,}っ?|[ぎき]ゃは{2,}っ?|[あおぎ]ゃー+っ?|[あいうえお]ー{2,}っ?)$/u;
export const soundCue = /[（(【\[]\s*(?:笑い声|笑い?|泣き声|拍手|歓声|悲鳴|ため息|咳|足音|物音|音楽|効果音|雑音|[^()（）【】\[\]\n]{1,16}の音|[♪♫]+)\s*[）)】\]]/gu;

export function noise(text: string) {
  const value = normalize(text.trim());
  return !/[\p{L}々]/u.test(value) || filler.test(value) || value.replace(soundCue, "") === "";
}

export function hidden(word: Pick<Word, "word" | "status" | "choice">) {
  return word.choice === "exclude" ||
    (word.choice !== "include" && (word.status.toUpperCase() === "IGNORED" || noise(word.word)));
}

async function vocabulary() {
  const response = await fetch(api.words, { method: "POST" });
  if (response.status === 401) location.replace("/");
  if (!response.ok) throw new Error("単語帳を開き直してください。");
  const words: Word[] = await response.json();
  return indexWords(words);
}

export function indexWords(words: Word[]) {
  const index = [];
  const bySpelling = new Map<string, Word>();
  const suppressed = new Set<string>();
  for (const word of words) {
    const term = normalize(word.word.trim());
    const reading = normalize(word.reading.trim());
    const key = term + "\n" + (reading || term);
    if (hidden(word)) {
      suppressed.add(term);
      if (!bySpelling.has(key)) bySpelling.set(key, word);
    } else {
      index.push({ word, fields: [term, reading] });
      bySpelling.set(key, word);
    }
  }
  return { words, index, bySpelling, suppressed };
}

export const wordsQuery = queryOptions({
  queryKey: ["words"],
  queryFn: vocabulary,
  staleTime: Infinity,
  gcTime: Infinity,
});

export const variantsQuery = queryOptions({
  queryKey: ["spellingVariants"], staleTime: Infinity,
  queryFn: async () => {
    const response = await fetch("/assets/heads/variants.json");
    if (!response.ok) throw new Error("表記を取得できませんでした");
    const result: { groups: [string, ...string[]][] } = await response.json();
    return result.groups;
  },
});
