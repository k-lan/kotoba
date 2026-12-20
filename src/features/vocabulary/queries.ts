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
  const { data: stems } = useQuery({
    queryKey: ["verbs"], staleTime: Infinity,
    queryFn: async () => {
      const response = await fetch("/assets/dict/verbs.json");
      if (!response.ok) throw new Error("辞書を読み込めませんでした");
      const verbs: { stems: Record<string, string> } = await response.json();
      return verbs.stems;
    },
  });
  return useMemo(
    () => data && annotator(captionWords(data.words, progress, keys), stems),
    [data, progress, keys, stems],
  );
}
