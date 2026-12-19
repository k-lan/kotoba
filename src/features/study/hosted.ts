import { interval, type Note } from "./queue.ts";

interface Today {
  id: string;
  revision: number;
  note?: Note;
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
  if (response.status === 409) throw new Error("Already reviewed elsewhere. Reopen Today.");
  if (!response.ok && response.status !== 404) throw new Error("Could not reach your collection. Reopen Today.");
  return response;
}

export async function hosted() {
  const result: Today = await (await post("today")).json();
  const media = new Map<string, File>();
  const note = result.note;
  if (note) {
    await Promise.all([note.audio,note.image].filter(Boolean).map(async name => {
      const response = await post("media?name=" + encodeURIComponent(name));
      if (!response.ok) return;
      const blob = await response.blob();
      media.set(name, new File([blob], name, {type:blob.type}));
    }));
  }
  const choices = (result.intervals ?? []).map((ms, index) => ({
    name: ["Again","Hard","Good","Easy"][index] ?? "",
    wait: interval(ms),
    async submit() {
      await post("rate", JSON.stringify({ id:result.id, revision:result.revision, rating:index+1 }));
    },
  }));
  return { ...result, note, choices, media, wake:result.wake ? new Date(result.wake) : undefined };
}
