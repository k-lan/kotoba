import { clipOrigin, type Clip, type Cue, type Source } from "./model.ts";
import { parseSubtitles } from "./subtitles.ts";

type Track = { index: number; codec: string; language: string; title: string };
type Info = {
  id: string;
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
  return "/__mining/" + route;
}

async function request(route: string, signal: AbortSignal, file?: File) {
  const response = await fetch(endpoint(route), {
    method: "POST", credentials: "omit", redirect: "error", signal,
    headers: { "X-Kotoba": "mining" }, body: file ?? null,
  }).catch(error => {
    if (signal.aborted) throw error;
    throw new Error("動画を読み込めません。");
  });
  if (!response.ok) throw new Error(await response.text());
  return response;
}

export async function openVideo(video: File, signal: AbortSignal) {
  if (!window.kotoba) throw new Error("デスクトップアプリで開いてください。");
  const info = await window.kotoba.open(video);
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
    name: video.name,
    async lines(track: string, signal: AbortSignal) {
      const cues = info.subtitles.find(t => String(t.index) === track)?.cues;
      if (cues) return cues;
      const response = await request("subtitles/" + id + "?track=" + track, signal);
      return parseSubtitles(await response.text());
    },
    async play(track: string, compatible: boolean, signal: AbortSignal) {
      const route = "play/" + id + "?track=" + track + (compatible ? "&compatible" : "");
      const url: string = await (await request(route, signal)).json();
      return url;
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
          return { audio, image, origin: clipOrigin("mkv", { start, end, frame }) };
        },
      };
    },
  };
}

export type LocalVideo = Awaited<ReturnType<typeof openVideo>>;
