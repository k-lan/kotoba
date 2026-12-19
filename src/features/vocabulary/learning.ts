import { queryOptions } from "@tanstack/react-query";
import type { Word } from "./data.ts";

export type Access = {
  lookup: (detail: readonly string[], anchor: HTMLElement, context?: string) => void;
  play: (name: string, report: (text: string) => void) => void;
  stop: () => void;
  clean: (text: string) => string;
  session: string;
};
export type ReviewSummary = {
  id: string;
  total: number;
  last: number;
  lapses: number;
  recent: number;
  misses: number;
  hard: number;
  assisted: number;
  latency: number | null;
};
type Probe = { id: string; trials: number; hits: number; practiced: number };
type Habit = { skill: string; mode: string; total: number; passed: number; latency: number };
type Scores = { reviews: ReviewSummary[]; probes: Probe[]; habits: Habit[] };
export type Context = {
  id: string;
  sentence: string;
  audio: string | null;
  target: number;
  mentioned: number;
  source: string;
  card: string | null;
  exposures: number;
  speaker: string | null;
  start: number | null;
};
export type Profile = {
  forecast: { skill: string; due: number; recall: number }[];
  contexts: Context[];
  skills: { skill: string; total: number; passed: number; latency: number | null; duration: number | null }[];
  actions: { kind: string; total: number }[];
  history: {
    atMs: number;
    rating: number;
    skill: string;
    hint: number | null;
    replays: number | null;
    lookups: number | null;
    reveal: number | null;
    duration: number | null;
  }[];
};
export async function post<T>(path: string, data: object): Promise<T> {
  const response = await fetch("/api/" + path, { method: "POST", body: JSON.stringify(data) });
  if (!response.ok) throw new Error("通信できませんでした");
  return response.json();
}
export function classify(review: ReviewSummary | undefined, probe: Probe | undefined) {
  if (!review) return "未評価";
  if (
    review.recent >= 3 &&
    review.misses === 0 &&
    ((probe && probe.hits < probe.trials && probe.trials >= 2 && probe.hits / probe.trials < 0.75) ||
      review.assisted >= 2)
  )
    return "要確認";
  if (review.misses >= 2 || review.hard >= 2) return "苦手";
  if (review.recent >= 5 && !review.misses && !review.hard) return "安定";
  return "学習中";
}
export function summarize({ reviews, probes, habits }: Scores) {
  const byId = new Map(probes.map((p) => [p.id, p]));
  const map = new Map(reviews.map((r) => [r.id, r]));
  const priority = (r: ReviewSummary) => {
    const p = byId.get(r.id);
    return (r.misses * 3 + r.hard + r.assisted) / r.recent + (p ? (p.trials - p.hits) / p.trials : 0);
  };
  const ids = reviews
    .slice()
    .sort(
      (a, b) =>
        (byId.get(a.id)?.practiced ?? 0) - (byId.get(b.id)?.practiced ?? 0) ||
        priority(b) - priority(a) ||
        b.last - a.last,
    )
    .map((r) => r.id);
  return { map, byId, ids, habits, category: (id: string) => classify(map.get(id), byId.get(id)) };
}
export type Progress = ReturnType<typeof summarize>;
export const progressQuery = queryOptions({
  queryKey: ["learning", "progress"],
  queryFn: async () => summarize(await post<Scores>("progress", {})),
  staleTime: 300000,
});
export function record(session: string, kind: string, data: object) {
  return post<{ inserted: number }>("events", [
    { ...data, kind, session, at: Date.now(), id: crypto.randomUUID() },
  ]);
}
export function detail(word: Word): string[] {
  return word.detail ? JSON.parse(word.detail) : [word.word, word.reading];
}
export function seconds(ms: number | null) {
  return ms === null ? "—" : (ms / 1000).toFixed(1) + "秒";
}
export const skill = (value: string) => (value === "listening" ? "聞き取り" : "読解");
export const pill =
  "shrink-0 rounded-full bg-white/8 px-3.5 py-2 text-sm transition-colors hover:bg-white/15 aria-pressed:bg-emerald-200 aria-pressed:text-black disabled:opacity-40";

export function applyProbe(previous: Progress, id: string, passed: boolean) {
  const probes = new Map(previous.byId);
  const prior = probes.get(id);
  probes.set(id, {
    id,
    trials: (prior?.trials ?? 0) + 1,
    hits: (prior?.hits ?? 0) + Number(passed),
    practiced: Date.now(),
  });
  return summarize({
    reviews: [...previous.map.values()],
    probes: [...probes.values()],
    habits: previous.habits,
  });
}
