import type { coverage } from "./coverage.ts";
import { distinct, type indexWords, key, noise, normalize, type Word } from "./data.ts";
import type { directory } from "./directory.ts";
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
  own: boolean;
};

export const pageSize = 50;

export function pageOf(lists: number[], wanted: number) {
  const total = lists.reduce((sum, length) => sum + length, 0);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, wanted), pages);
  let start = (page - 1) * pageSize;
  const ranges = lists.map((length): [number, number] => {
    const range: [number, number] = [Math.max(0, start), Math.max(0, Math.min(length, start + pageSize))];
    start -= length;
    return range;
  });
  return { page, pages, ranges };
}

export function pageSlots(page: number, pages: number) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const middle = Math.min(Math.max(page, 4), pages - 3);
  return [
    1,
    middle === 4 ? 2 : undefined,
    middle - 1,
    middle,
    middle + 1,
    middle === pages - 3 ? pages - 1 : undefined,
    pages,
  ];
}

export function searchWords({ data, counts, expressions, progress, terms, query, group, statusFilter, sort, own }: Search) {
  function matches(w?: Word) {
    if (group !== "すべての習熟度" && (!w || progress?.category(w.id) !== group)) return false;
    if (!w) return statusFilter === "すべて" || statusFilter === "未習得";
    const state = counts.states.get(w.id);
    if (!state) return false;
    if (statusFilter === "聞き取り") return counts.listening.has(w.id);
    return statusFilter === "すべて" || state === statusFilter;
  }
  let statusMatch = false;
  const groups: [Word[], Word[], Word[]] = [[], [], []];
  for (const { word: w, fields } of data?.index ?? []) {
    const status = counts.states.get(w.id) ?? "";
    if (query && status.includes(query)) statusMatch = true;
    if (!matches(w)) continue;
    if (!query || fields.includes(query)) groups[0].push(w);
    else if (fields.some((f) => f.startsWith(query))) groups[1].push(w);
    else if (fields.some((f) => f.includes(query)) || status.includes(query) ||
      (expressions.size && normalize(expressions.get(key(w))?.meaning ?? "").includes(query))) groups[2].push(w);
  }
  const parts = !statusMatch && terms?.length ? terms : undefined;
  const profile = ({ word }: Hit) =>
    data?.bySpelling.get(key({ word: word.written, reading: word.reading }));
  const unowned = ({ word }: Hit) => !noise(word.written) && !data?.suppressed.has(normalize(word.written)) && matches();
  const sentence = own ? undefined : parts?.filter(hit => {
    const w = profile(hit);
    return w ? matches(w) : unowned(hit);
  });
  const missing = own ? distinct((parts ?? []).filter(hit => !profile(hit) && unowned(hit)), hit => hit.word.written) : [];
  const linked = sentence && new Set(sentence.map(profile));
  const identify = (word: { id: string }) => counts.keys.get(word.id) ?? word.id;
  const seen = new Set([...linked ?? []].flatMap(item => item ? [identify(item)] : []));
  const translated = own ? (parts ?? []).flatMap(hit => {
    const w = profile(hit);
    return w && matches(w) ? [w] : [];
  }) : [];
  const hits = distinct([...groups.flat(), ...translated].filter(w => !linked?.has(w)), identify, seen);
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
  return { hits, sentence, missing, profile, extra, count };
}
