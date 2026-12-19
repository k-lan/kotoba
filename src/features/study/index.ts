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
  upcoming?: (Note & {id:string; revision:number; intervals:number[]})[];
  intervals?: number[];
  due: number;
  reviewed: number;
  wake: number | null;
}

async function post(path: string, body?: string) {
  const response = await fetch("/api/" + path, { method:"POST", keepalive:path === "rate" || path === "undo" || path === "edit", body:body ?? null }).catch(() => { throw new Error("通信できませんでした。もう一度お試しください。"); });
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
  if (existing) {
    cache.delete(name);
    cache.set(name,existing);
    return existing;
  }
  const oldest = cache.keys().next().value;
  if (cache.size >= 8 && oldest) cache.delete(oldest);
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

export async function fetchQueue(): Promise<Today> {
  return (await post("today")).json();
}

export async function prepare(result: Today) {
  const media = new Map<string, File>();
  const { note } = result;
  const names = (card: Note) => [card.audio, card.image].filter(Boolean);
  const current = note ? names(note) : [];
  await Promise.all(current.map(async name => {
    const file = await preload(name);
    if (file) media.set(name,file);
  }));
  return session(result,media);
}

export type Session = ReturnType<typeof session>;

function session(result:Today,media:Map<string,File>) {
  const {note} = result;
  function preview(): Session | undefined {
    const [next,...rest] = result.upcoming ?? [];
    const counts = {reviewed:result.reviewed+1,due:result.due-1,wake:result.wake};
    if (!next) {
      if (counts.due) return;
      return session({...counts,id:"",revision:0},media);
    }
    if ([next.audio,next.image].some(name => name && !media.has(name))) return;
    return session({...counts,note:next,id:next.id,revision:next.revision,intervals:next.intervals,upcoming:rest},media);
  }
  function restored(): Session {
    return session({...result,revision:result.revision+2},media);
  }
  const choices = (result.intervals ?? []).map((ms, index) => ({
    name: ["もう一度","難しい","正解","簡単"][index] ?? "",
    wait: interval(ms),
    async submit(elapsedMs:number) {
      const response = await post("rate", JSON.stringify({ id:result.id, revision:result.revision, rating:index+1, elapsedMs }));
      const receipt: { eventId:string; next?:Today } = await response.json();
      return {
        next:receipt.next,
        undo:async () => { await post("undo", JSON.stringify({ eventId:receipt.eventId })); },
      };
    },
  }));
  async function edit(after:Pick<Note,"ja"|"target"|"definition">) {
    if (!note) throw new Error("カードが見つかりません。");
    const { ja, target, definition } = note;
    const before = {ja,target,definition};
    Object.assign(note,after);
    try {
      await post("edit",JSON.stringify({id:result.id,before,after}));
    } catch (error) {
      Object.assign(note,before);
      throw error;
    }
  }
  function warm() {
    for (const next of result.upcoming ?? []) {
      for (const name of [next.audio,next.image]) if (name && !media.has(name))
        void preload(name).then(file => { if (file) media.set(name,file); },() => {});
    }
  }
  return { ...result, note, choices, media, edit, preview, restored, warm, wake:result.wake ? new Date(result.wake) : undefined };
}
