import { api, type Insight, type StudyPath } from "../../contracts.ts";
import { queryOptions } from "@tanstack/react-query";
import type { Word } from "./data.ts";

export type Access = {
  lookup: (detail: readonly string[], anchor: HTMLElement, context?: string) => void;
  play: (name: string, report: (text: string) => void) => void;
  stop: () => void;
  clean: (text: string) => string;
  session: string;
};
type ReviewSummary = {
  id: string;
  total: number;
  last: number;
  lapses: number;
  recent: number;
  misses: number;
  hard: number;
  assisted: number;
  listeningDays: number;
  latency: number | null;
};
type Scores = { reviews: ReviewSummary[] };
type Context = {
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
export async function post<T>(path: StudyPath, data: object): Promise<T> {
  const response = await fetch(path, { method: "POST", body: JSON.stringify(data) });
  if (!response.ok) throw new Error("通信できませんでした");
  return response.json();
}
function classify(review: ReviewSummary | undefined) {
  if (!review) return "未評価";
  if (review.recent >= 3 && review.misses === 0 && review.assisted >= 2) return "要確認";
  if (review.misses >= 2 || review.hard >= 2) return "苦手";
  if (review.recent >= 5 && !review.misses && !review.hard) return "安定";
  return "学習中";
}
export function summarize({ reviews }: Scores) {
  const map = new Map(reviews.map((r) => [r.id, r]));
  return { map, category: (id: string) => classify(map.get(id)) };
}
export type Progress = ReturnType<typeof summarize>;
export const progressQuery = queryOptions({
  queryKey: ["learning", "progress"],
  queryFn: async () => summarize(await post<Scores>(api.progress, {})),
  staleTime: 300000,
});
export function record(session: string, kind: string, data: object) {
  return post<{ inserted: number }>(api.events, [
    { ...data, kind, session, at: Date.now(), id: crypto.randomUUID() },
  ]);
}
export function detail(word: Word): string[] {
  const parts: unknown = word.detail && JSON.parse(word.detail);
  return Array.isArray(parts) && typeof parts[0] === "string" ? parts : [word.word, word.reading];
}
export function seconds(ms: number | null) {
  return ms === null ? "—" : (ms / 1000).toFixed(1) + "秒";
}
export const shortDate = new Intl.DateTimeFormat("ja-JP", { month: "short", day: "numeric" });
export const lookupHistory = (word: { term: string; reading: string; exclude?: string | undefined }) => post<Insight>(api.word, word);
