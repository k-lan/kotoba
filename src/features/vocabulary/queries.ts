import { api, japaneseText, loadAsset, type SplitLines, type WordMark, type WordPiece, type WordQuestion } from "../../contracts.ts";
import { useMemo } from "react";
import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";
import { annotator } from "./annotate.ts";
import { captionWords, variantKeys } from "./coverage.ts";
import { applyMark, indexWords, variantsQuery, wordsQuery } from "./data.ts";
import { post, progressQuery, summarize } from "./learning.ts";

export function useVocabulary(enabled = true) {
  const { data, error } = useQuery({ ...wordsQuery, enabled });
  const stats = useQuery({ ...progressQuery, enabled });
  const variants = useQuery({ ...variantsQuery, enabled });
  const keys = useMemo(
    () => data && variants.data && variantKeys(data.words, variants.data),
    [data, variants.data],
  );
  return { data, error, stats, variants, keys };
}

const commonQuery = queryOptions({
  queryKey: ["commonTerms"], staleTime: Infinity, networkMode: "always",
  queryFn: async () => new Set(await (await import("./common.ts")).commonTerms()),
});

export function useCaptionAnnotator() {
  const { data, stats: { data: progress }, keys } = useVocabulary();
  const { data: common } = useQuery(commonQuery);
  return useMemo(
    () => data && annotator(captionWords(data.words, progress, keys), common),
    [data, progress, keys, common],
  );
}

export function useSettledAnnotator() {
  const { stats, variants } = useVocabulary();
  const annotate = useCaptionAnnotator();
  return stats.isPending || variants.isPending ? undefined : annotate;
}

export function previewMark(client: QueryClient, mark: WordMark) {
  const words = client.getQueryData(wordsQuery.queryKey)?.words;
  const applied = words && applyMark(words, mark, fields => ({ ...fields, id: "marked:" + fields.word }));
  if (!applied) return;
  const { id } = applied.after;
  for (const { queryKey } of [wordsQuery, progressQuery]) void client.cancelQueries({ queryKey });
  const score = client.getQueryData(progressQuery.queryKey)?.map.get(id);
  function rescore(restored: NonNullable<typeof score>[]) {
    client.setQueryData(progressQuery.queryKey, current => current &&
      summarize({ reviews: [...Array.from(current.map.values()).filter(review => review.id !== id), ...restored] }));
  }
  client.setQueryData(wordsQuery.queryKey, indexWords(applied.words));
  if (score) rescore([]);
  return () => {
    client.setQueryData(wordsQuery.queryKey, current => current && indexWords(applied.revert(current.words)));
    if (score) rescore([score]);
  };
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

export async function readSentence(text: string, split: SplitLines = splitLines): Promise<WordPiece[]> {
  const lines = await split(text.split(/(?<=\n)/), []);
  return lines.flat().map(({ text, word, lemma = "" }) => ({
    text,
    detail: /\p{Script=Han}/u.test(text) || word && japaneseText.test(text) && !/^[ぁ-ゖ]$/.test(text)
      ? [text, "", "", "", "", lemma] : undefined,
  }));
}
export const findWord = async (text: string, reading?: string) => (await import("./lexicon.ts")).findWord(text, reading);

const askSenses = (questions: WordQuestion[]) => post<(number | null)[]>(api.wordSenses, questions);

export const refineLines = lazily(async () => (await import("./doubts.ts")).createRefiner(splitLines, askSenses));
