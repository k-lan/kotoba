import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import type { SplitLines, Token } from "../../contracts.ts";
import type { Annotate } from "./model.ts";

const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
const batch = 40;
const cached = { staleTime: Infinity, gcTime: 60_000, retry: false, networkMode: "always" } satisfies { networkMode: "always"; [key: string]: unknown };

export function draftWords(text: string) {
  return Array.from(segmenter.segment(text), part => ({ text: part.segment, unknown: false }));
}

export function batches(texts: readonly string[]) {
  const unique = [...new Set(texts)].filter(Boolean);
  return Array.from({ length: Math.ceil(unique.length / batch) }, (_, i) => unique.slice(i * batch, (i + 1) * batch));
}

export function useWords(texts: readonly string[], shown: string | undefined, split: SplitLines, annotate: Annotate | undefined) {
  const groups = useMemo(() => batches(texts), [texts]);
  const now = useQuery({
    ...cached, queryKey: ["split", [shown]], enabled: !!shown, queryFn: () => split(shown ? [shown] : []),
  });
  const ready = useQueries({
    queries: groups.map(group => ({ ...cached, queryKey: ["split", group], queryFn: () => split(group) })),
    combine: results => results.map(result => result.data),
  });
  return useMemo(() => {
    const lines = new Map<string, Token[]>();
    for (const [i, group] of groups.entries()) {
      for (const [j, tokens] of (ready[i] ?? []).entries()) {
        const text = group[j];
        if (text) lines.set(text, tokens);
      }
    }
    if (shown && now.data?.[0]) lines.set(shown, now.data[0]);
    return (text: string) => {
      const tokens = lines.get(text);
      if (!tokens) return draftWords(text);
      return annotate ? annotate(tokens) : tokens.map(({ word: _, ...token }) => ({ ...token, unknown: false }));
    };
  }, [groups, ready, now.data, shown, annotate]);
}
