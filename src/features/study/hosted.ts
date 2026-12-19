import { interval, type Note } from "./queue.ts";

interface Today {
  id: string;
  revision: number;
  note?: Note;
  upcoming?: Note[];
  intervals?: number[];
  due: number;
  reviewed: number;
  total: number;
  available: number;
  wake: number | null;
}

async function post(path: string, body?: string) {
  const response = await fetch("/api/" + path, { method:"POST", body:body ?? null });
  if (response.status === 401) location.replace("/");
  if (response.status === 409) throw new Error("Review changed elsewhere. Reopen Today.");
  if (!response.ok && !(response.status === 404 && path.startsWith("media?"))) throw new Error("Could not reach your collection. Reopen Today.");
  return response;
}

const cache = new Map<string, Promise<File | undefined>>();

async function download(name: string) {
  const response = await post("media?name=" + encodeURIComponent(name));
  if (!response.ok) return;
  const blob = await response.blob();
  return new File([blob], name, { type: blob.type });
}

function preload(name: string) {
  const existing = cache.get(name);
  if (existing) return existing;
  const pending = download(name);
  cache.set(name, pending);
  void pending.catch(() => {
    if (cache.get(name) === pending) cache.delete(name);
  });
  return pending;
}

let next: Today | undefined;

export async function hosted() {
  const result: Today = next ?? await (await post("today")).json();
  next = undefined;
  const media = new Map<string, File>();
  const { note, upcoming = [] } = result;
  const names = (card: Note) => [card.audio, card.image].filter(Boolean);
  const current = note ? names(note) : [];
  const wanted = new Set([...current, ...upcoming.flatMap(names)]);
  for (const name of cache.keys()) if (!wanted.has(name)) cache.delete(name);
  for (const name of wanted) {
    void preload(name).then(file => {
      if (file) media.set(name, file);
    }, () => {});
  }
  await Promise.all(current.map(preload));
  const choices = (result.intervals ?? []).map((ms, index) => ({
    name: ["Again","Hard","Good","Easy"][index] ?? "",
    wait: interval(ms),
    async submit(elapsedMs:number) {
      const response = await post("rate", JSON.stringify({ id:result.id, revision:result.revision, rating:index+1, elapsedMs }));
      const receipt: { eventId:string; next?:Today } = await response.json();
      next = receipt.next;
      return async () => { await post("undo", JSON.stringify({ eventId:receipt.eventId })); };
    },
  }));
  return { ...result, note, choices, media, wake:result.wake ? new Date(result.wake) : undefined };
}
