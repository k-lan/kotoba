import { clipOrigin, youtubeLink, type Cue, type Source } from "../features/mining/index.ts";
import type { Request, Reply } from "./bridge.ts";
import { displayedCaption } from "./captions.ts";
import { streamingSource } from "./capture.ts";

export type Site = {
  name: string;
  key: "youtube" | "netflix";
  generates: boolean;
  id: () => string | undefined;
  title: () => string;
  player: () => HTMLElement | null;
  busy: (player: HTMLElement) => boolean;
  caption: (player: HTMLElement) => string;
  seek: (video: HTMLVideoElement, time: number) => void;
  captions: (id: string, request: (message: Request) => Promise<Reply>) => Promise<Cue[]>;
  source: (video: HTMLVideoElement, id: string, active: () => boolean) => Source;
};

async function cues(reply: Promise<Reply>) {
  const result = await reply;
  if (!("cues" in result)) throw new Error("字幕を取得できません。");
  return result.cues;
}

export const youtube: Site = {
  name: "YouTube", key: "youtube", generates: true,
  id: () => youtubeLink(location.href)?.id,
  title: () => document.title.replace(/^\(\d+\) /, "").replace(/ - YouTube$/, ""),
  player: () => document.getElementById("movie_player"),
  busy: player => player.matches(".ad-showing,.ad-interrupting"),
  caption: player => displayedCaption(player, ".ytp-caption-segment"),
  seek(video, time) { video.currentTime = time; },
  captions: (id, request) => cues(request({ kind: "captions", id })),
  source: streamingSource,
};

type Connect = (found: (id: string, url: string) => void) => { seek: (ms: number) => void };

export function netflix(connect: Connect): Site {
  const tracks = new Map<string, string>();
  const page = connect((id, url) => tracks.set(id, url));
  async function track(id: string) {
    for (let tries = 0; tries < 80; tries++) {
      const url = tracks.get(id);
      if (url) return url;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error("この作品に日本語字幕が見つかりません。");
  }
  let title = "";
  return {
    name: "Netflix", key: "netflix", generates: false,
    id: () => /^\/watch\/(\d+)/.exec(location.pathname)?.[1],
    title() {
      const parts = document.querySelectorAll("[data-uia='video-title'] :not(:has(*)), [data-uia='video-title']:not(:has(*))");
      title = Array.from(parts, part => part.textContent?.trim()).filter(Boolean).join(" ") || title;
      return title || "Netflix";
    },
    player: () => document.querySelector("[data-uia='player']"),
    busy: () => false,
    caption: player => displayedCaption(player, ".player-timedtext-text-container"),
    seek: (_, time) => page.seek(time * 1000),
    captions: async (id, request) => cues(request({ kind: "captions", id, url: await track(id) })),
    source: (video, id) => ({
      duration: video.duration, capture: async clip => ({ origin: clipOrigin("netflix:" + id, clip) }),
    }),
  };
}
