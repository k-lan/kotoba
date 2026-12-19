import { youtubeOrigin, type Clip, type Cue, type Source } from "./model.ts";
import { parseSubtitles } from "./subtitles.ts";

type Track = { index: number; codec: string; language: string; title: string };
type Info = {
  id: string;
  title?: string;
  audio: Track[];
  subtitles: (Track & { cues?: Cue[] })[];
  duration: number;
};

declare global {
  interface Desktop {
    open: (file: File) => Promise<Info>;
  }
}

function rank(track: Track) {
  const japanese = /^(ja|jpn)$/i.test(track.language) || /japanese|日本語/i.test(track.title);
  const unknown = !track.language || track.language === "und";
  const extra = /commenta?ry|signs|songs|コメンタリー/i.test(track.title);
  return (japanese ? 0 : unknown ? 2 : 4) + (extra ? 10 : 0) + (track.codec === "subrip" ? 0 : 1);
}

export function preferred(tracks: Track[], allowOtherLanguages: boolean) {
  const first = tracks.toSorted((a, b) => rank(a) - rank(b))[0];
  return first && (allowOtherLanguages || rank(first) < 4) ? String(first.index) : "";
}

export function label(t: Track) {
  if (t.index < 0) return t.title;
  return [t.index + 1, t.language, t.title, t.codec.toUpperCase()].filter(Boolean).join(" · ");
}

function endpoint(route: string) {
  if (window.kotoba) return "/__mining/" + route;
  if (location.origin === "https://fluffest.com") return "http://127.0.0.1:47183/" + route;
  if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) return "/__mining/" + route;
  throw new Error("ローカルの動画ヘルパーに接続できません。");
}

async function request(route: string, signal: AbortSignal, file?: File) {
  const response = await fetch(endpoint(route), {
    method: "POST", credentials: "omit", redirect: "error", signal,
    headers: { "X-Kotoba": "mining" }, body: file ?? null,
  }).catch(error => {
    if (signal.aborted) throw error;
    throw new Error("このパソコンで pnpm mine を起動し、ローカル接続を許可してください。");
  });
  if (response.status === 404 || response.headers.get("content-type")?.includes("text/html"))
    throw new Error("pnpm dev を起動し、localhost で開いてください。");
  if (!response.ok) throw new Error(await response.text());
  return response;
}

export async function youtubeCaptions(id: string): Promise<Cue[]> {
  const response = await request("captions/" + id, AbortSignal.timeout(35000));
  return response.json();
}

export type Video = File | { id: string; start: number };

export async function openVideo(video: Video, signal: AbortSignal) {
  let info: Info;
  if (video instanceof File && window.kotoba) info = await window.kotoba.open(video);
  else {
    const response = video instanceof File
      ? await request("open", signal, video)
      : await request("youtube/" + video.id, signal);
    info = await response.json();
  }
  const id = info.id;
  function close() {
    void fetch(endpoint("close/" + id), {
      method: "POST", keepalive: true, redirect: "error", credentials: "omit", headers: { "X-Kotoba": "mining" },
    }).catch(() => {});
  }
  if (signal.aborted) close();
  signal.throwIfAborted();
  signal.addEventListener("abort", close, { once: true });
  return {
    info,
    name: video instanceof File ? video.name : info.title ?? "YouTube",
    start: video instanceof File || video.start >= info.duration ? 0 : video.start,
    async lines(track: string, signal: AbortSignal) {
      const cues = info.subtitles.find(t => String(t.index) === track)?.cues;
      if (cues) return cues;
      const response = await request("subtitles/" + id + "?track=" + track, signal);
      return parseSubtitles(await response.text());
    },
    async play(track: string, compatible: boolean, signal: AbortSignal) {
      const route = "play/" + id + "?track=" + track + (compatible ? "&compatible" : "");
      const response = await request(route, signal);
      if (window.kotoba) {
        const url: string = await response.json();
        return url;
      }
      return response.blob();
    },
    source(track: string): Source {
      return {
        duration: info.duration,
        async capture({ start, end, frame }: Clip, signal) {
          const query = new URLSearchParams({
            track, start: String(start), end: String(end), frame: String(frame),
          });
          async function extract(kind: string, extension: string) {
            const response = await request(kind + "/" + id + "?" + query, signal);
            const blob = await response.blob();
            return new File([blob], "sentence" + extension, { type: blob.type });
          }
          const [audio, image] = await Promise.all([extract("audio", ".mp3"), extract("image", ".jpg")]);
          if (video instanceof File) return { audio, image };
          return { audio, image, origin: youtubeOrigin(video.id, { start, end, frame }) };
        },
      };
    },
  };
}

export type LocalVideo = Awaited<ReturnType<typeof openVideo>>;
