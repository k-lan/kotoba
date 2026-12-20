import { api } from "../../contracts.ts";
import { queryOptions } from "@tanstack/react-query";
export type Word = { id: string; word: string; reading: string; status: string; detail?: string };

export function label(status: string) {
  switch (status.toUpperCase()) {
    case "DECK":
      return "カード";
    case "KNOWN":
      return "習得済み";
    case "IGNORED":
      return "対象外";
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

async function vocabulary() {
  const response = await fetch(api.words, { method: "POST" });
  if (response.status === 401) location.replace("/");
  if (!response.ok) throw new Error("単語帳を開き直してください。");
  const words: Word[] = await response.json();
  const index = words.map((word) => ({
    word,
    fields: [normalize(word.word), normalize(word.reading)],
    status: label(word.status),
  }));
  const bySpelling = new Map(index.map(({ fields, word }) => [fields[0] + "\n" + (fields[1] || fields[0]), word]));
  return { words, index, bySpelling };
}

export const wordsQuery = queryOptions({
  queryKey: ["words"],
  queryFn: vocabulary,
  staleTime: Infinity,
  gcTime: Infinity,
});
