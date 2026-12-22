import { api, loadAsset, type SplitLines, type WordQuestion } from "../../contracts.ts";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { annotator } from "./annotate.ts";
import { captionWords, variantKeys } from "./coverage.ts";
import { variantsQuery, wordsQuery } from "./data.ts";
import { post, progressQuery } from "./learning.ts";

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

function lazily(load: () => Promise<SplitLines>): SplitLines {
  let ready: Promise<SplitLines> | undefined;
  return async (texts, names) => {
    ready ??= load().catch((error) => {
      ready = undefined;
      throw error;
    });
    return (await ready)(texts, names);
  };
}

export const splitLines = lazily(async () => {
  const [{ createSplitter }, { stems }] = await Promise.all([import("./split.ts"), loadAsset<{ stems: Record<string, string> }>("dict/verbs")]);
  return createSplitter(stems);
});

const lexicon = () => import("./lexicon.ts");
export const readSentence = async (text: string) => (await lexicon()).readSentence(text);
export const findWord = async (text: string, reading?: string) => (await lexicon()).findWord(text, reading);

const askSenses = (questions: WordQuestion[]) => post<(number | null)[]>(api.wordSenses, questions);

export const refineLines = lazily(async () => (await import("./doubts.ts")).createRefiner(splitLines, askSenses));
