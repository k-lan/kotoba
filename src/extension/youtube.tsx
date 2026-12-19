import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { youtubeLink, type Save } from "../features/mining/index.ts";
import { annotator } from "../features/vocabulary/index.ts";
import { encode, type Reply, type Request } from "./bridge.ts";
import { changePanel, type Panel, type Command } from "./menu.ts";
import { Overlay } from "./overlay.tsx";

declare const OVERLAY_CSS: string;

export function startYoutube(send: (message: Request) => Promise<Reply>) {
  async function request(message: Request) {
    const reply = await send(message);
    if ("error" in reply) throw new Error(reply.error);
    return reply;
  }

  async function connect() {
    const reply = await request({ kind: "words" });
    if (!("words" in reply)) throw new Error("単語帳を取得できません。");
    return annotator(reply.words);
  }

  async function lookup(text: string) {
    const reply = await request({ kind: "lookup", text });
    return "entry" in reply ? reply.entry : null;
  }

  async function captions(id: string) {
    const reply = await request({ kind: "captions", id });
    if (!("cues" in reply)) throw new Error("字幕を取得できません。");
    return reply.cues;
  }

  const save: Save = async ({ audio, image, ...card }) => {
    if (!audio || !image) throw new Error("音声と画像が必要です。");
    const reply = await request({ kind: "save", card, audio: await encode(audio), image: await encode(image) });
    if (!("added" in reply)) throw new Error("保存できませんでした。");
    return reply;
  };

  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  let panel: Panel = { menu: "compact", transcript: false };
  let mounted: ReturnType<typeof mount> | undefined;

  function command(action: Command) {
    panel = changePanel(panel, action);
    if (action === "toggle" && panel.menu === "open") {
      void client.refetchQueries({
        type: "active",
        predicate: query => query.state.status === "error" && ["words", "captions"].includes(String(query.queryKey[0])),
      });
    }
    mounted?.render();
  }

  function mount(player: HTMLElement, video: HTMLVideoElement, id: string) {
    const host = document.createElement("kotoba-miner");
    const shadow = host.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(OVERLAY_CSS);
    shadow.adoptedStyleSheets = [sheet];
    player.append(host);
    const root = createRoot(shadow);
    const active = () => host.isConnected && video.isConnected && id === youtubeLink(location.href)?.id &&
      !player.matches(".ad-showing,.ad-interrupting");
    async function undo(receipt: string) {
      const reply = await request({ kind: "undoCreation", receipt, source: "youtube:" + id });
      if (!("removed" in reply)) throw new Error("保存を取り消せませんでした。");
      return reply.removed;
    }
    function render() {
      root.render(<QueryClientProvider client={client}>
        <Overlay {...{ player, video, host, id, active, panel, command, connect, lookup, captions, save, undo }} />
      </QueryClientProvider>);
    }
    render();
    return { video, id, render, host, remove() { root.unmount(); host.remove(); } };
  }

  function sync() {
    const id = youtubeLink(location.href)?.id;
    const player = document.getElementById("movie_player");
    const video = player?.querySelector("video.html5-main-video");
    if (mounted && mounted.id === id && video === mounted.video && mounted.host.isConnected) return;
    mounted?.remove();
    panel = { ...panel, transcript: false };
    mounted = id && player && video instanceof HTMLVideoElement ? mount(player, video, id) : undefined;
  }

  document.addEventListener("yt-navigate-finish", sync);
  document.addEventListener("loadedmetadata", sync, true);
  sync();
  return { toggle: () => command("toggle"), refresh: () => client.invalidateQueries({ queryKey: ["words"] }) };
}
