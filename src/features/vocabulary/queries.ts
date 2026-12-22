import { api, type SplitLines, type WordQuestion } from "../../contracts.ts";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { annotator } from "./annotate.ts";
import { captionWords, variantKeys } from "./coverage.ts";
import { variantsQuery, wordsQuery } from "./data.ts";
import { progressQuery } from "./learning.ts";

export function useVocabulary() {
  const { data, error } = useQuery(wordsQuery);
  const stats = useQuery(progressQuery);
  const variants = useQuery(variantsQuery);
  const keys = useMemo(
    () => data && variants.data && variantKeys(data.words, variants.data),
    [data, variants.data],
  );
  return { data, error, stats, variants, keys };
}

export function useCaptionAnnotator() {
  const { data, stats: { data: progress }, keys } = useVocabulary();
  return useMemo(
    () => data && annotator(captionWords(data.words, progress, keys)),
    [data, progress, keys],
  );
}

let splitter: Promise<SplitLines> | undefined;

async function verbStems() {
  const response = await fetch("/assets/dict/verbs.json");
  if (!response.ok) throw new Error("辞書を読み込めませんでした");
  const verbs: { stems: Record<string, string> } = await response.json();
  return verbs.stems;
}

export const splitLines: SplitLines = async (texts, names) => {
  splitter ??= Promise.all([import("./split.ts"), verbStems()]).then(([{ createSplitter }, stems]) =>
    createSplitter(stems)).catch(error => {
      splitter = undefined;
      throw error;
    });
  return (await splitter)(texts, names);
};

let refiner: Promise<SplitLines> | undefined;

async function askSenses(questions: WordQuestion[]): Promise<(number | null)[]> {
  const response = await fetch(api.wordSenses, { method: "POST", body: JSON.stringify(questions) });
  if (!response.ok) throw new Error("単語を確認できませんでした");
  return response.json();
}

export const refineLines: SplitLines = async (texts, names) => {
  refiner ??= import("./doubts.ts").then(({ createRefiner }) => createRefiner(splitLines, askSenses)).catch(error => {
    refiner = undefined;
    throw error;
  });
  return (await refiner)(texts, names);
};
