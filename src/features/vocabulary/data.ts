import { api, kana, loadAsset, type StudyPath, type WordMark } from "../../contracts.ts";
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

export function distinct<T>(items: readonly T[], identify: (item: T) => string, seen = new Set<string>()) {
  return items.filter((item) => {
    const id = identify(item);
    return !seen.has(id) && !!seen.add(id);
  });
}

export function normalize(value: string) {
  return kana(value).toLowerCase();
}

const filler = /^(?:[ぁぃぅぇぉっー々]+|[あえお]{3,}っ?|え[ーえ]+と|うー+ん|あは{2,}っ?|は{3,}っ?|う?ふふっ|うふふ+|ふ{3,}っ?|へ{3,}っ?|[ぎき]ゃは{2,}っ?|[あおぎ]ゃー+っ?|[あいうえお]ー{2,}っ?)$/u;
export const soundCue = /[（(【\[]\s*(?:笑い声|笑い?|泣き声|拍手|歓声|悲鳴|ため息|咳|足音|物音|音楽|効果音|雑音|[^()（）【】\[\]\n]{1,16}の音|[♪♫]+)\s*[）)】\]]/gu;

export function key(word: Pick<Word, "word" | "reading">) {
  return normalize(word.word.trim()) + "\n" + normalize(word.reading.trim() || word.word.trim());
}

export function noise(text: string) {
  const value = normalize(text.trim());
  return !/[\p{L}々]/u.test(value) || filler.test(value) || value.replace(soundCue, "") === "";
}

export function hidden(word: Pick<Word, "word" | "status" | "choice">) {
  return word.choice === "exclude" ||
    (word.choice !== "include" && (word.status.toUpperCase() === "IGNORED" || noise(word.word)));
}

export type Marked = Pick<Word, "word" | "reading" | "status" | "choice" | "marked">;

export function applyMark<T extends Marked>(words: readonly T[], mark: WordMark, create: (fields: Marked) => T) {
  const { word, reading, status } = mark;
  const matches = words.filter(item => item.word === word);
  const before = matches.length > 1 ? matches.find(item => item.reading === reading) : matches[0];
  if (matches.length && !before) return;
  const base = before ?? create({ word, reading, status: "UNKNOWN" });
  const marked = words.reduce((latest, item) => Math.max(latest, item.marked ?? 0), 0) + 1;
  const after: T = status === "IGNORED" ? { ...base, choice: "exclude" } : { ...base, choice: "include", status, marked };
  return {
    after,
    words: before ? words.map(item => item === before ? after : item) : [...words, after],
    revert: (current: readonly T[]) => current.flatMap(item =>
      item.word !== word || item.reading !== after.reading || item.status !== after.status || item.choice !== after.choice
        ? [item] : before ? [before] : []),
  };
}

export const stored = { staleTime: Infinity, networkMode: "always" } satisfies { networkMode: "always"; [key: string]: unknown };

export async function request(path: StudyPath, data: object | null, failure: string, reasons: Record<number, string> = {}, signal?: AbortSignal) {
  const response = await fetch(path, { method: "POST", body: data && JSON.stringify(data), signal: signal ?? null });
  if (response.status === 401) location.replace("/");
  if (!response.ok) throw new Error(reasons[response.status] ?? failure);
  return response;
}

export function indexWords(words: Word[]) {
  const index = [];
  const bySpelling = new Map<string, Word>();
  const suppressed = new Set<string>();
  for (const word of words) {
    const term = normalize(word.word.trim());
    const spelling = key(word);
    if (hidden(word)) {
      suppressed.add(term);
      if (!bySpelling.has(spelling)) bySpelling.set(spelling, word);
    } else {
      index.push({ word, fields: [term, normalize(word.reading.trim())] });
      bySpelling.set(spelling, word);
    }
  }
  return { words, index, bySpelling, suppressed };
}

export const wordsQuery = queryOptions({
  queryKey: ["words"],
  queryFn: async () => {
    const words: Word[] = await (await request(api.words, null, "単語帳を開き直してください。")).json();
    return indexWords(words);
  },
  staleTime: Infinity,
  gcTime: Infinity,
});

export const variantsQuery = queryOptions({
  queryKey: ["spellingVariants"], staleTime: Infinity,
  queryFn: async () => {
    const { groups } = await loadAsset<{ groups: [string, ...string[]][] }>("heads/variants", "表記を取得できませんでした");
    return groups;
  },
});
