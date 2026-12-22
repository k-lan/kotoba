import { api, type CardFields, type CardDraft, type GeneratedAction, type SaveResult } from "../../contracts.ts";
import { cardForm } from "./card.ts";
import { useRef, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { post, preloadImages, queue, mediaQuery, statsQuery, type Today } from "./queries.ts";

export { mediaQuery, statsQuery, type Today };
export const loadRecentCards = () => import("./recent.tsx");
export const loadGenerated = () => import("./generated.tsx");
export const loadStats = () => import("./stats.tsx");
export const loadWeek = async () => ({ default: (await import("./stats.tsx")).Week });

export function interval(ms: number) {
  if (ms < 3600000) return Math.max(1, Math.round(ms / 60000)) + "分";
  if (ms < 86400000) return Math.round(ms / 3600000) + "時間";
  return Math.round(ms / 86400000) + "日";
}

type RecordGrade = { eventId: string; next?: Today };
type Undo = { rating?: number; before: Today; eventId?: string; at: number };

export function preview(before: Today): Today {
  const [note, ...upcoming] = before.upcoming ?? [];
  const counts = { due: before.due - 1, reviewed: before.reviewed + 1, wake: before.wake };
  if (!note) return { ...counts, id: "", revision: 0 };
  return { ...counts, id: note.id, revision: note.revision, intervals: note.intervals, note, upcoming };
}

export function replenish(current: Today, saved: Today): Today {
  if (!current.note || !saved.upcoming) return current;
  const at = saved.upcoming.findIndex(n => n.id === current.id && n.revision === current.revision);
  if (at < 0) return current;
  const tail = saved.upcoming.slice(at + 1);
  const buffered = current.upcoming ?? [];
  if (tail.length <= buffered.length || !buffered.every((n, i) =>
    n.id === tail[i]?.id && n.revision === tail[i]?.revision)) return current;
  return { ...current, upcoming: tail };
}

export function restored(before: Today) {
  return { ...before, revision: before.revision + 2 };
}

type Write = { before: Today; generation: number; run: () => Promise<Today | undefined> };

export function useStudy(reviewing: boolean) {
  const client = useQueryClient();
  const [last, setLast] = useState<Undo>();
  const generation = useRef(0);
  const [error, report] = useState("");
  const key = ["review-write"];
  const writing = useMutation({
    mutationKey: key,
    scope: { id: "schedule" },
    retry: false,
    mutationFn: (job: Write) =>
      job.generation === generation.current ? job.run() : Promise.resolve(undefined),
    onError: (reason, job) => {
      if (job.generation !== generation.current) return;
      generation.current++;
      client.setQueryData(queue.queryKey, job.before);
      setLast(undefined);
      report(reason.message);
    },
    onSettled: async (data, _, job) => {
      if (client.isMutating({ mutationKey: key }) !== 1) {
        if (data && job.generation === generation.current)
          client.setQueryData(queue.queryKey, current => current && replenish(current, data));
        return;
      }
      void client.invalidateQueries({ queryKey: statsQuery.queryKey });
      void client.invalidateQueries({ queryKey: ["learning"] });
      if (data && job.generation === generation.current) client.setQueryData(queue.queryKey, data);
      else await client.invalidateQueries({ queryKey: queue.queryKey });
    },
  });
  const editing = useMutation({
    mutationFn: async ({ card, after }: { card: Today; after: CardFields }) => {
      if (!card.note) throw new Error("カードが見つかりません。");
      const { ja, target, definition } = card.note;
      await post(api.edit, JSON.stringify({ id: card.id, before: { ja, target, definition }, after }));
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["cards"] });
      void client.invalidateQueries({ queryKey: ["learning"] });
    },
    onError: (_, vars) => {
      client.setQueryData(queue.queryKey, vars.card);
    },
  });
  const busy = writing.isPending || editing.isPending;
  const today = useQuery({
    ...queue,
    refetchOnWindowFocus: !busy && !reviewing,
    refetchOnReconnect: !busy,
    refetchInterval: ({ state }) => {
      const wake = state.data?.wake;
      if (reviewing || busy || !wake || state.error || wake - Date.now() > 2147483647) return false;
      return Math.max(1000, wake - Date.now() + 250);
    },
  });
  const card = today.data;
  const note = card?.note;
  const saveData =
    "connection" in navigator &&
    typeof navigator.connection === "object" &&
    navigator.connection &&
    "saveData" in navigator.connection &&
    navigator.connection.saveData;
  const warm = reviewing || !saveData;
  const audio = useQuery(mediaQuery(warm ? (note?.audio ?? "") : ""));
  const image = useQuery(mediaQuery(warm ? (note?.image ?? "") : "", "auto"));
  const ahead = reviewing ? (card?.upcoming?.slice(0, saveData ? 1 : 6) ?? []) : [];
  const names = new Set([...ahead.map((n) => n.audio), ...ahead.slice(0, 2).map((n) => n.image)].filter(Boolean));
  useQueries({
    queries: Array.from(names, (name) => mediaQuery(name, name === ahead[0]?.audio ? "high" : "low")),
    combine: () => null,
  });

  useQuery({
    queryKey: ["dueImages", reviewing],
    enabled: reviewing && !!card?.due,
    queryFn: ({ signal }) => preloadImages(client, signal),
    gcTime: 0,
    staleTime: Infinity,
  });

  function change(next: Today, run: Write["run"]) {
    const before = client.getQueryData(queue.queryKey);
    if (!before) return;
    report("");
    void client.cancelQueries({ queryKey: queue.queryKey });
    client.setQueryData(queue.queryKey, next);
    writing.mutate({ before, generation: generation.current, run });
  }
  function grade(index: number, elapsedMs: number, evidence: object) {
    const current = client.getQueryData(queue.queryKey);
    if (!card?.note || editing.isPending || card.id !== current?.id || card.revision !== current.revision) return;
    const receipt: Undo = { rating: index, before: current, at: performance.now() };
    setLast(receipt);
    change(preview(current), async () => {
      const response = await post(
        api.rate,
        JSON.stringify({ id: card.id, revision: card.revision, rating: index + 1, elapsedMs, evidence }),
      );
      const result: RecordGrade = await response.json();
      receipt.eventId = result.eventId;
      if (card.id.startsWith("mine-") && card.note?.target)
        void client.invalidateQueries({ queryKey: ["words"], refetchType: "none" });
      return result.next;
    });
  }
  function remove(action: "known" | "reject") {
    const current = client.getQueryData(queue.queryKey);
    if (!card?.note || editing.isPending || card.id !== current?.id || card.revision !== current.revision) return;
    const receipt: Undo = { before: current, at: performance.now() };
    setLast(receipt);
    change({ ...preview(current), reviewed: current.reviewed }, async () => {
      const response = await post(api.generated, JSON.stringify({ action, id: card.id } satisfies GeneratedAction));
      const result: { eventId: string } = await response.json();
      receipt.eventId = result.eventId;
      if (action === "known") void client.invalidateQueries({ queryKey: ["words"] });
      return undefined;
    });
  }
  async function celebrated() {
    const current = client.getQueryData(queue.queryKey);
    if (current) client.setQueryData(queue.queryKey, { ...current, celebrate: false });
    await post(api.generated, JSON.stringify({ action: "celebrated" } satisfies GeneratedAction)).catch(() => undefined);
  }
  function undo() {
    if (!last || editing.isPending) return;
    setLast(undefined);
    if (last.rating === undefined) {
      change(last.before, async () => {
        if (!last.eventId) throw new Error("操作を取り消せませんでした。");
        await post(api.generated, JSON.stringify({ action: "restore", eventId: last.eventId } satisfies GeneratedAction));
        void client.invalidateQueries({ queryKey: ["words"] });
        return undefined;
      });
      return;
    }
    change(restored(last.before), async () => {
      if (!last.eventId) throw new Error("評価を取り消せませんでした。");
      await post(api.undo, JSON.stringify({ eventId: last.eventId }));
      return undefined;
    });
  }
  async function edit(after: CardFields) {
    if (!card?.note) throw new Error("カードが見つかりません。");
    void client.cancelQueries({ queryKey: queue.queryKey });
    client.setQueryData(queue.queryKey, { ...card, note: { ...card.note, ...after, analysis: null } });
    await editing.mutateAsync({ card, after });
  }
  async function logout() {
    if (busy) return;
    const response = await fetch(api.logout, { method: "POST" }).catch(() => null);
    if (response?.ok) {
      client.clear();
      location.replace("/");
    } else report("ログアウトできませんでした。");
  }
  function refresh() {
    void client.invalidateQueries({ queryKey: ["cards"] });
    if (busy) return;
    report("");
    void client.invalidateQueries({ queryKey: queue.queryKey });
    void client.invalidateQueries({ queryKey: ["dueImages"] });
    void client.invalidateQueries({ queryKey: statsQuery.queryKey });
    void client.invalidateQueries({ queryKey: ["learning"] });
  }
  return {
    card,
    grade,
    remove,
    celebrated,
    undo,
    edit,
    logout,
    refresh,
    last,
    busy,
    saving: editing.isPending,
    audio: audio.data,
    image: image.data,
    imagePending: image.isLoading,
    audioPending: audio.isLoading,
    loading: !card || (!!card.due && !note),
    error: error || today.error?.message || audio.error?.message || image.error?.message,
  };
}

export { cardForm };

export async function createCard(draft: CardDraft) {
  const body = cardForm(draft);
  const response = await post(api.create, body);
  const result: SaveResult = await response.json();
  return result.added && draft.origin ? { ...result, source: draft.origin.source } : result;
}

export async function undoCreation(receipt: string, source?: string) {
  const response = await post(api.undoCreation, JSON.stringify({ receipt, source }));
  return response.ok;
}
