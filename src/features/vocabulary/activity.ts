import { api } from "../../contracts.ts";
import { useCallback, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Word } from "./lexicon.ts";
import { post } from "./learning.ts";

export type Totals = {
  lemma: string;
  reading: string;
  opens: number;
  views: number;
  lookups: number;
  external: number;
  last: number;
  duration: number;
};
type History = { queries: { query: string; total: number; last: number }[]; words: Totals[] };
type Observation = {
  kind: "dictionarySearch" | "dictionaryOpen" | "dictionaryView" | "dictionaryTime" | "dictionaryExample";
  query: string;
  word?: Word;
  source: string;
  durationMs?: number;
  rank?: number;
  path?: readonly string[];
  parent?: number | undefined;
  example?: number;
};
export type RecordActivity = (events: Observation[]) => void;
const historyKey = ["learning", "dictionary"];

export function useActivity(session: string, origin: string, card: string | undefined) {
  const history = useQuery({
    queryKey: historyKey,
    queryFn: () => post<History>(api.dictionary, {}),
  });
  return { history, ...useRecorder(session, origin, card) };
}

export function useRecorder(session: string, origin: string, card?: string) {
  const client = useQueryClient();
  const save = useMutation({
    retry: 2,
    mutationFn: async (rows: { id: string; kind: string }[]) => {
      const response = await fetch(api.events, {
        method: "POST",
        keepalive: true,
        body: JSON.stringify(rows),
      });
      if (!response.ok) throw new Error();
    },
    onSuccess: (_, rows) => {
      if (rows.some((row) => row.kind !== "dictionaryView")) {
        void client.invalidateQueries({ queryKey: historyKey });
        void client.invalidateQueries({ queryKey: ["learning", "profile"] });
      }
    },
  });
  const { mutate } = save;
  const record: RecordActivity = useCallback(
    (events) => {
      const rows = events.map(({ word, ...event }) => ({
        ...event,
        id: crypto.randomUUID(),
        at: Date.now(),
        session,
        origin,
        card,
        lemma: word?.written,
        reading: word?.reading,
        jmdictId: word?.id,
        common: word?.common,
      }));
      for (let i = 0; i < rows.length; i += 25) mutate(rows.slice(i, i + 25));
    },
    [mutate, session, origin, card],
  );
  return { record, save };
}

export function useViews(hits: readonly { word: Word }[], query: string, source: string, record: RecordActivity) {
  const seen = useRef(new Set<number>());
  return useCallback(
    (node: HTMLUListElement) => {
      const observer = new IntersectionObserver(
        (entries) => {
          const events: Observation[] = [];
          for (const entry of entries) {
            const rank = Number(entry.target.getAttribute("data-rank"));
            const word = hits[rank - 1]?.word;
            if (!word || seen.current.has(rank) || entry.intersectionRatio < 0.5 || document.hidden) continue;
            seen.current.add(rank);
            events.push({ kind: "dictionaryView", query, word, rank, source });
          }
          if (events.length) record(events);
        },
        { threshold: 0.5 },
      );
      for (const row of node.children) observer.observe(row);
      return () => observer.disconnect();
    },
    [hits, query, source, record],
  );
}

export function measureTime(send: (ms: number) => void) {
  let start = document.hidden ? undefined : performance.now();
  function finish() {
    if (start === undefined) return;
    const ms = Math.round(performance.now() - start);
    start = undefined;
    if (ms > 0) send(ms);
  }
  function change() {
    if (document.hidden) finish();
    else start = performance.now();
  }
  document.addEventListener("visibilitychange", change);
  window.addEventListener("pagehide", finish);
  return () => {
    finish();
    document.removeEventListener("visibilitychange", change);
    window.removeEventListener("pagehide", finish);
  };
}
