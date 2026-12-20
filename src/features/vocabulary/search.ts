import type { coverage } from "./coverage.ts";
import { type indexWords, noise, normalize, type Word } from "./data.ts";
import { type directory, key } from "./directory.ts";
import type { Progress } from "./learning.ts";
import type { Hit } from "./lexicon.ts";

type Search = {
  data: ReturnType<typeof indexWords> | undefined;
  counts: ReturnType<typeof coverage>;
  expressions: ReturnType<typeof directory>["terms"];
  progress: Progress | undefined;
  terms: Hit[] | undefined;
  query: string;
  group: string;
  statusFilter: string;
  sort: string;
};

export function searchWords({ data, counts, expressions, progress, terms, query, group, statusFilter, sort }: Search) {
  function matches(w?: Word) {
    if (group !== "すべての習熟度" && (!w || progress?.category(w.id) !== group)) return false;
    if (!w) return statusFilter === "すべて" || statusFilter === "未習得";
    const state = counts.states.get(w.id);
    if (!state) return false;
    if (statusFilter === "推定語彙") return state === "習得済み";
    if (statusFilter === "聞き取り") return counts.listening.has(w.id);
    return statusFilter === "すべて" || state === statusFilter;
  }
  let statusMatch = false;
  const unknown = new Set<string>();
  const groups: [Word[], Word[], Word[]] = [[], [], []];
  for (const { word: w, fields } of data?.index ?? []) {
    const status = counts.states.get(w.id) ?? "";
    if (query && status.includes(query)) statusMatch = true;
    if (status === "未習得") unknown.add(counts.keys.get(w.id) ?? w.id);
    if (!matches(w)) continue;
    if (!query || fields.includes(query)) groups[0].push(w);
    else if (fields.some((f) => f.startsWith(query))) groups[1].push(w);
    else if (fields.some((f) => f.includes(query)) || status.includes(query) ||
      (expressions.size && normalize(expressions.get(key(w))?.meaning ?? "").includes(query))) groups[2].push(w);
  }
  const parts = !statusMatch && terms?.some((hit) => hit.surface) ? terms : undefined;
  const profile = ({ word }: Hit) =>
    data?.bySpelling.get(normalize(word.written) + "\n" + normalize(word.reading));
  const sentence = parts?.filter(hit => {
    const w = profile(hit);
    return w ? matches(w) : !noise(hit.word.written) && !data?.suppressed.has(normalize(hit.word.written)) && matches();
  });
  const linked = sentence && new Set(sentence.map(profile));
  const seen = new Set<string>();
  for (const item of linked ?? []) if (item) seen.add(counts.keys.get(item.id) ?? item.id);
  const hits = groups.flat().filter(w => {
    if (linked?.has(w)) return false;
    const key = counts.keys.get(w.id) ?? w.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const extra = query && statusFilter === "すべて" && group === "すべての習熟度"
    ? [...expressions.values()].filter(term => !data?.bySpelling.has(key(term)) &&
        [term.word,term.reading,term.meaning].some(value => normalize(value).includes(query)))
    : [];
  const count = hits.length + (sentence?.length ?? 0) + extra.length;
  if (progress && sort !== "標準") {
    const score = (w?: Word) => {
      const r = w && progress.map.get(w.id);
      if (!r) return -1;
      return sort === "最近" ? r.last : sort === "時間が長い順" ? (r.latency ?? -1) : r.lapses;
    };
    hits.sort((a, b) => score(b) - score(a));
    sentence?.sort((a, b) => score(profile(b)) - score(profile(a)));
  }
  return { hits, sentence, profile, extra, unknown: unknown.size, count };
}
