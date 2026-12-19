import { useRef, useState } from "react";
import { queryOptions, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";

interface Note {
  ja: string;
  detail?: string | null;
  target: string;
  definition: string;
  audio: string;
  image: string;
}

export function interval(ms: number) {
  if (ms < 3600000) return Math.max(1, Math.round(ms / 60000)) + "分";
  if (ms < 86400000) return Math.round(ms / 3600000) + "時間";
  return Math.round(ms / 86400000) + "日";
}

export interface Today {
  id: string;
  revision: number;
  note?: Note;
  upcoming?: (Note & { id: string; revision: number; intervals: number[] })[];
  intervals?: number[];
  due: number;
  reviewed: number;
  wake: number | null;
}

async function post(path: string, body?: string | FormData, priority: RequestPriority = "auto") {
  const response = await fetch("/api/" + path, {
    method: "POST",
    priority,
    keepalive: path === "rate" || path === "undo" || path === "edit",
    body: body ?? null,
  }).catch(() => {
    throw new Error("通信できませんでした。もう一度お試しください。");
  });
  if (response.status === 401) location.replace("/");
  if (path === "create" && response.status === 413) throw new Error("添付ファイルは合計8MB未満にしてください。");
  if (path === "create" && response.status === 415) throw new Error("MP3、WebM音声、JPEG、PNG、WebPを選んでください。");
  if (path === "edit" && response.status === 409)
    throw new Error("別の画面で編集されました。変更内容をコピーしてから再読み込みしてください。");
  if (response.status === 409) throw new Error("別の画面で更新されました。復習リストを更新してください。");
  if (!response.ok && !(response.status === 404 && path.startsWith("media?")))
    throw new Error("接続できませんでした。もう一度お試しください。");
  return response;
}

type Fields = Pick<Note, "ja" | "target" | "definition">;
type Day = { day: string; total: number; again: number; elapsed: number; timed: number };
type RecordGrade = { eventId: string; next?: Today };
type Undo = { before: Today; eventId?: string; at: number };

export const statsQuery = queryOptions({
  queryKey: ["stats"],
  queryFn: async (): Promise<Day[]> => (await post("stats")).json(),
  staleTime: 60000,
});

const queue = queryOptions({
  queryKey: ["today"],
  queryFn: async (): Promise<Today> => (await post("today")).json(),
  staleTime: (q) => Math.min(60000, Math.max(0, (q.state.data?.wake ?? Infinity) - q.state.dataUpdatedAt)),
});

export function mediaQuery(name: string, priority: RequestPriority = "high") {
  return queryOptions({
    queryKey: ["media", name],
    enabled: !!name,
    staleTime: Infinity,
    gcTime: 60000,
    async queryFn() {
      const response = await post("media?name=" + encodeURIComponent(name), undefined, priority);
      if (!response.ok) return null;
      const blob = await response.blob();
      return new File([blob], name, { type: blob.type });
    },
  });
}

export function preview(before: Today): Today {
  const [note, ...upcoming] = before.upcoming ?? [];
  const counts = { due: before.due - 1, reviewed: before.reviewed + 1, wake: before.wake };
  if (!note) return { ...counts, id: "", revision: 0 };
  return { ...counts, id: note.id, revision: note.revision, intervals: note.intervals, note, upcoming };
}

export function restored(before: Today) {
  return { ...before, revision: before.revision + 2 };
}

type Write = { generation: number; run: () => Promise<Today | undefined> };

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
      setLast(undefined);
      report(reason.message);
    },
    onSettled: async (data, _, job) => {
      if (client.isMutating({ mutationKey: key }) !== 1) return;
      void client.invalidateQueries({ queryKey: statsQuery.queryKey });
      void client.invalidateQueries({ queryKey: ["learning"] });
      if (data && job.generation === generation.current) client.setQueryData(queue.queryKey, data);
      else await client.invalidateQueries({ queryKey: queue.queryKey });
    },
  });
  const editing = useMutation({
    mutationFn: async ({ card, after }: { card: Today; after: Fields }) => {
      if (!card.note) throw new Error("カードが見つかりません。");
      const { ja, target, definition } = card.note;
      await post("edit", JSON.stringify({ id: card.id, before: { ja, target, definition }, after }));
    },
    onSuccess: () => {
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
  const names = new Set([...ahead.map((n) => n.audio), ...ahead.map((n) => n.image)].filter(Boolean));
  useQueries({
    queries: Array.from(names, (name) => mediaQuery(name, name === ahead[0]?.audio ? "auto" : "low")),
    combine: () => null,
  });

  function change(next: Today, run: Write["run"]) {
    report("");
    void client.cancelQueries({ queryKey: queue.queryKey });
    client.setQueryData(queue.queryKey, next);
    writing.mutate({ generation: generation.current, run });
  }
  function grade(index: number, elapsedMs: number, evidence: object) {
    if (!card?.note || editing.isPending || card !== client.getQueryData(queue.queryKey)) return;
    const receipt: Undo = { before: card, at: performance.now() };
    setLast(receipt);
    change(preview(card), async () => {
      const response = await post(
        "rate",
        JSON.stringify({ id: card.id, revision: card.revision, rating: index + 1, elapsedMs, evidence }),
      );
      const result: RecordGrade = await response.json();
      receipt.eventId = result.eventId;
      return result.next;
    });
  }
  function undo() {
    if (!last || editing.isPending) return;
    setLast(undefined);
    change(restored(last.before), async () => {
      if (!last.eventId) throw new Error("評価を取り消せませんでした。");
      await post("undo", JSON.stringify({ eventId: last.eventId }));
      return undefined;
    });
  }
  async function edit(after: Fields) {
    if (!card?.note) throw new Error("カードが見つかりません。");
    void client.cancelQueries({ queryKey: queue.queryKey });
    client.setQueryData(queue.queryKey, { ...card, note: { ...card.note, ...after } });
    await editing.mutateAsync({ card, after });
  }
  async function logout() {
    if (busy) return;
    const response = await fetch("/logout", { method: "POST" }).catch(() => null);
    if (response?.ok) {
      client.clear();
      location.replace("/");
    } else report("ログアウトできませんでした。");
  }
  function refresh() {
    if (busy) return;
    report("");
    void client.invalidateQueries({ queryKey: queue.queryKey });
    void client.invalidateQueries({ queryKey: statsQuery.queryKey });
    void client.invalidateQueries({ queryKey: ["learning"] });
  }
  return {
    card,
    grade,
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
    loading: !card || (!!card.due && !note) || audio.isLoading,
    error: error || today.error?.message || audio.error?.message || image.error?.message,
  };
}

export async function createCard(draft: Fields & {
  audio?: File;
  image?: File;
  origin?: { source: string; startMs: number; endMs: number; frameMs: number };
}) {
  const body = new FormData();
  body.set("ja", draft.ja);
  body.set("target", draft.target);
  body.set("definition", draft.definition);
  if (draft.origin) {
    for (const [key, value] of Object.entries(draft.origin)) body.set(key, String(value));
  }
  if (draft.audio) body.set("audio", draft.audio, "audio");
  if (draft.image) body.set("image", draft.image, "image");
  const response = await post("create", body);
  const result: { added: boolean } = await response.json();
  return result.added;
}
