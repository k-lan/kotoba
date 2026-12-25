import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { segmenter, understand, type ReadWord, type SplitLines, type Token } from "../../contracts.ts";
import { findNames } from "./names.ts";
import type { Annotate } from "./model.ts";

const batch = 40;
const cached = { staleTime: Infinity, gcTime: 60_000, retry: false, networkMode: "always" } satisfies { networkMode: "always"; [key: string]: unknown };

function draftWords(text: string) {
  return Array.from(segmenter.segment(text), (part): ReadWord => ({ text: part.segment, unknown: false }));
}

export function batches(texts: readonly string[]) {
  const unique = [...new Set(texts)].filter(Boolean);
  return Array.from({ length: Math.ceil(unique.length / batch) }, (_, i) => unique.slice(i * batch, (i + 1) * batch));
}

export function japanese(texts: readonly string[]) {
  const text = texts.join("");
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  return (text.match(/[ぁ-ゖァ-ヺ]/gu)?.length ?? 0) > letters / 10;
}

export function useWords(texts: readonly string[], shown: string | undefined, split: SplitLines, refine: SplitLines, annotate: Annotate | undefined) {
  const groups = useMemo(() => batches(texts), [texts]);
  const names = useMemo(() => findNames(texts), [texts]);
  const now = useQuery({
    ...cached, queryKey: ["split", names, [shown]], enabled: !!shown, queryFn: () => split(shown ? [shown] : [], names),
  });
  const ready = useQueries({
    queries: groups.map(group => ({ ...cached, queryKey: ["split", names, group], queryFn: () => split(group, names) })),
    combine: results => results.map(result => result.data),
  });
  const drafted = ready.length > 0 && ready.every(Boolean);
  const spoken = useMemo(() => japanese(texts), [texts]);
  const checked = useQueries({
    queries: groups.map(group => ({
      ...cached, queryKey: ["refine", names, group], enabled: drafted && spoken, queryFn: () => refine(group, names),
    })),
    combine: results => results.map(result => result.data),
  });
  const wordsIn = useMemo(() => {
    const lines = new Map<string, Token[]>();
    for (const [i, group] of groups.entries()) {
      for (const [j, tokens] of (checked[i] ?? ready[i] ?? []).entries()) {
        const text = group[j];
        if (text) lines.set(text, tokens);
      }
    }
    if (shown && now.data?.[0] && !lines.has(shown)) lines.set(shown, now.data[0]);
    return (text: string) => {
      const tokens = lines.get(text);
      if (!tokens) return draftWords(text);
      return annotate ? annotate(tokens) : tokens.map(({ word: _, ...token }) => ({ ...token, unknown: false }));
    };
  }, [groups, ready, checked, now.data, shown, annotate]);
  const settled = drafted && spoken && !!annotate;
  const understanding = useMemo(
    () => settled ? understand(texts.flatMap(text => wordsIn(text).map((word): [ReadWord, number] => [word, 1]))) : undefined,
    [settled, texts, wordsIn],
  );
  return { wordsIn, understanding };
}
