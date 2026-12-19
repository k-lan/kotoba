interface Note {
  ja: string;
  detail?: string | null;
  target: string;
  definition: string;
  audio: string;
  image: string;
};

function interval(ms: number) {
  if (ms < 3600000) return Math.max(1, Math.round(ms / 60000)) + "分";
  if (ms < 86400000) return Math.round(ms / 3600000) + "時間";
  return Math.round(ms / 86400000) + "日";
}

interface Today {
  id: string;
  revision: number;
  note?: Note;
  upcoming?: Note[];
  intervals?: number[];
  due: number;
  reviewed: number;
  wake: number | null;
}

async function post(path: string, body?: string) {
  const response = await fetch("/api/" + path, { method:"POST", body:body ?? null }).catch(() => { throw new Error("通信できませんでした。もう一度お試しください。"); });
  if (response.status === 401) location.replace("/");
  if (path === "edit" && response.status === 409) throw new Error("別の画面で編集されました。変更内容をコピーしてから再読み込みしてください。");
  if (response.status === 409) throw new Error("別の画面で更新されました。復習リストを更新してください。");
  if (!response.ok && !(response.status === 404 && path.startsWith("media?"))) throw new Error("接続できませんでした。もう一度お試しください。");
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

export async function overview(): Promise<{due:number;reviewed:number;wake:number|null}> {
  return (await post("home")).json();
}

let next: Today | undefined;

export async function today() {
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
    name: ["もう一度","難しい","正解","簡単"][index] ?? "",
    wait: interval(ms),
    async submit(elapsedMs:number) {
      const response = await post("rate", JSON.stringify({ id:result.id, revision:result.revision, rating:index+1, elapsedMs }));
      const receipt: { eventId:string; next?:Today } = await response.json();
      next = receipt.next;
      return async () => { await post("undo", JSON.stringify({ eventId:receipt.eventId })); };
    },
  }));
  async function edit(after:Pick<Note,"ja"|"target"|"definition">) {
    if (!note) throw new Error("カードが見つかりません。");
    const { ja, target, definition } = note;
    await post("edit",JSON.stringify({id:result.id,before:{ja,target,definition},after}));
    Object.assign(note,after);
  }
  return { ...result, note, choices, media, edit, wake:result.wake ? new Date(result.wake) : undefined };
}
