import type { MarkWord, SplitLines } from "../contracts.ts";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReportTime, type Save } from "../features/mining/index.ts";
import type { annotator, applyMark, Marked } from "../features/vocabulary/index.ts";
import { encode, type Reply, type Request, type SubtitleAction } from "./bridge.ts";
import { changePanel, type Panel, type Command } from "./menu.ts";
import { Overlay } from "./overlay.tsx";
import type { Site } from "./site.ts";

declare const OVERLAY_CSS: string;

export function startPlayer(site: Site, send: (message: Request) => Promise<Reply>, vocabulary: { annotator: typeof annotator; applyMark: typeof applyMark }) {
  async function request(message: Request) {
    const reply = await send(message);
    if ("error" in reply) throw new Error(reply.error);
    return reply;
  }

  async function connect() {
    const reply = await request({ kind: "words" });
    if (!("words" in reply)) throw new Error("単語帳を取得できません。");
    return reply.words;
  }

  async function connectCommon() {
    const reply = await request({ kind: "common" });
    if (!("common" in reply)) throw new Error("頻出語を取得できません。");
    return new Set(reply.common);
  }

  const splitter = (kind: "split" | "refine"): SplitLines => async (texts, names) => {
    const reply = await request({ kind, texts, names });
    if (!("lines" in reply)) throw new Error("字幕を分割できません。");
    return reply.lines;
  };
  const split = splitter("split");
  const refine = splitter("refine");

  async function lookup(text: string) {
    const reply = await request({ kind: "lookup", text });
    return "entry" in reply ? reply.entry : null;
  }

  function dictionary(text: string) {
    void send({ kind: "dictionary", text }).catch(() => undefined);
  }

  const captions = (id: string) => site.captions(id, request);

  const save: Save = async ({ audio, image, ...card }) => {
    const reply = await request({ kind: "save", card, audio: audio && await encode(audio), image: image && await encode(image) });
    if (!("added" in reply)) throw new Error("保存できませんでした。");
    if (reply.added) refreshWords();
    return reply;
  };

  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  function refreshWords() {
    if (!client.isMutating({ mutationKey: ["word-mark"] })) void client.invalidateQueries({ queryKey: ["words"] });
  }
  let panel: Panel = { menu: "compact", transcript: false };
  let mounted: ReturnType<typeof mount> | undefined;

  function command(action: Command) {
    panel = changePanel(panel, action);
    if (action === "toggle" && panel.menu === "open") {
      void client.refetchQueries({
        type: "active",
        predicate: query => query.state.status === "error" && ["words", "commonTerms", "captions"].includes(String(query.queryKey[0])),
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
    const active = () => host.isConnected && video.isConnected && id === site.id() && !site.busy(player);
    const markWord: MarkWord = {
      preview(mark) {
        const words = client.getQueryData<Marked[]>(["words"]);
        const applied = words && vocabulary.applyMark(words, mark, fields => fields);
        if (!applied) return;
        void client.cancelQueries({ queryKey: ["words"] });
        client.setQueryData(["words"], applied.words);
        return () => client.setQueryData<Marked[]>(["words"], current => current && applied.revert(current));
      },
      async save(mark) {
        const reply = await request({ kind: "mark", id, mark });
        if (!("marked" in reply)) throw new Error("保存できませんでした。");
      },
      refresh: () => void client.invalidateQueries({ queryKey: ["words"] }),
    };
    async function undo(receipt: string) {
      const reply = await request({ kind: "undoCreation", receipt, source: site.key + ":" + id });
      if (!("removed" in reply)) throw new Error("保存を取り消せませんでした。");
      if (reply.removed) refreshWords();
      return reply.removed;
    }
    function generate(action: SubtitleAction) {
      return request({ kind: "subtitles", id, action, duration: video.duration });
    }
    const reportTime: ReportTime = (activity, ms) => {
      void send({ kind: "time", id, activity, ms }).catch(() => undefined);
    };
    function render() {
      root.render(<QueryClientProvider client={client}>
        <Overlay {...{ site, player, video, host, id, active, panel, command, connect, connectCommon, annotate: vocabulary.annotator, split, refine, lookup, markWord, dictionary, captions, generate, save, undo, reportTime }} />
      </QueryClientProvider>);
    }
    render();
    return { video, id, render, host, remove() { root.unmount(); host.remove(); } };
  }

  function sync() {
    const id = site.id();
    const player = site.player();
    const video = player?.querySelector("video");
    if (mounted && mounted.id === id && video === mounted.video && mounted.host.isConnected) return;
    mounted?.remove();
    panel = { ...panel, transcript: false };
    mounted = id && player && video ? mount(player, video, id) : undefined;
  }

  document.addEventListener("yt-navigate-finish", sync);
  document.addEventListener("loadedmetadata", sync, true);
  document.addEventListener("playing", sync, true);
  sync();
  return { toggle: () => command("toggle") };
}
