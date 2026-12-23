import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { api, maxCardBytes, type StudyPath, type CardFields, type DeletedAction, type GeneratedAction } from "../../contracts.ts";

interface Note extends CardFields {
  detail?: string | null;
  analysis?: string | null;
  audio: string;
  image: string;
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
  celebrate?: boolean;
}

export async function post(path: StudyPath, body?: string | FormData, priority: RequestPriority = "auto", query = "") {
  const response = await fetch(path + query, {
    method: "POST",
    priority,
    keepalive: path === api.rate || path === api.undo || path === api.edit || path === api.generated || path === api.deleted,
    body: body ?? null,
  }).catch(() => {
    throw new Error("通信できませんでした。もう一度お試しください。");
  });
  if (response.status === 401) location.replace("/");
  if (path === api.create && response.status === 413) throw new Error("添付ファイルは合計" + maxCardBytes / 1024 ** 2 + "MB未満にしてください。");
  if (path === api.create && response.status === 415) throw new Error("MP3、WebM音声、JPEG、PNG、WebPを選んでください。");
  if (path === api.edit && response.status === 409)
    throw new Error("別の画面で編集されました。変更内容をコピーしてから再読み込みしてください。");
  if (path === api.undoCreation && response.status === 409) return response;
  if (response.status === 409) throw new Error("別の画面で更新されました。復習リストを更新してください。");
  if (!response.ok && !(response.status === 404 && path === api.media))
    throw new Error("接続できませんでした。もう一度お試しください。");
  return response;
}

export const generate = (action: GeneratedAction) => post(api.generated, JSON.stringify(action));

export const changeDeleted = (action: DeletedAction) => post(api.deleted, JSON.stringify(action));

export type Day = { day: string; total: number; again: number; elapsed: number; timed: number; watching: number; mining: number; dictionary: number };

export const statsQuery = queryOptions({
  queryKey: ["stats"],
  queryFn: async (): Promise<Day[]> => (await post(api.stats)).json(),
  staleTime: 60000,
});

export function hold(current: Today | undefined, saved: Today): Today {
  if (!current?.note || !saved.note) return saved;
  const { id, revision, note, intervals = [], upcoming = [] } = saved;
  const cards = [{ ...note, id, revision, intervals }, ...upcoming];
  const held = cards.find(card => card.id === current.id);
  if (!held || held.id === id) return saved;
  return {
    ...saved, id: held.id, revision: held.revision, intervals: held.intervals, note: held,
    upcoming: cards.filter(card => card !== held),
  };
}

export const queue = queryOptions({
  queryKey: ["today"],
  queryFn: async ({ client, queryKey }): Promise<Today> => {
    const saved: Today = await (await post(api.today)).json();
    return hold(client.getQueryData<Today>(queryKey), saved);
  },
  staleTime: (q) => Math.min(60000, Math.max(0, (q.state.data?.wake ?? Infinity) - q.state.dataUpdatedAt)),
});

export function mediaQuery(name: string, priority: RequestPriority = "high") {
  return queryOptions({
    queryKey: ["media", name],
    enabled: !!name,
    staleTime: Infinity,
    gcTime: 60000,
    async queryFn() {
      const response = await post(api.media, undefined, priority, "?name=" + encodeURIComponent(name));
      if (!response.ok) return null;
      const blob = await response.blob();
      return new File([blob], name, { type: blob.type });
    },
  });
}

export async function preloadImages(client: QueryClient, signal: AbortSignal) {
  const names: string[] = await (await post(api.today, undefined, "low", "?images")).json();
  const pending = new Set(names).values();
  async function load() {
    for (const name of pending) {
      if (signal.aborted) return;
      await client.prefetchQuery({ ...mediaQuery(name, "low"), gcTime: 1800000 });
    }
  }
  await Promise.all([load(), load()]);
  return true;
}
