import { captionWords, variantKeys } from "../../src/features/vocabulary/coverage.ts";
import { summarize } from "../../src/features/vocabulary/learning.ts";
import { api, wordStates, maxCardBytes, pagePaths } from "../../src/contracts.ts";
import { findEntry, miningLookup } from "../../src/features/mining/dictionary.ts";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { fetchCaptions } from "../mining/youtube.mjs";
import { createSplitter } from "../../src/features/vocabulary/split.ts";
import { createRefiner } from "../../src/features/vocabulary/doubts.ts";
import { senseCache } from "./senses.mjs";
import { subtitleService } from "./subtitles.mjs";
import { azureWords } from "../mining/speech.mjs";
import { attachments } from "../../src/youtube/bridge.ts";
import { cardForm } from "../../src/features/study/index.ts";
import { interfaceFile } from "./interface.mjs";
import { libraryOrigin, trusted, youtubePage } from "./policy.mjs";

async function asset(root, path, ui) {
  const file = pagePaths.includes(path) ? "/index.html" : path;
  if (file !== "/assets/dict/verbs.json" && file !== "/index.html" && file !== "/assets/heads/credits.txt" && file !== "/assets/heads/initials.json" && file !== "/assets/heads/variants.json" &&
    !/^\/assets\/(dict|heads)\/\d{1,3}\.json$/.test(file) &&
    !/^\/assets\/[\w-]+\.data-[\w-]+\.js$/.test(file) &&
    !(file.startsWith("/assets/") && interfaceFile(file.slice(8))))
    return new Response(null, { status: 404 });
  const type = file.endsWith(".txt") ? "text/plain" : file.endsWith(".json") ? "application/json" : file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html";
  return new Response(ui?.get(file) ?? await readFile(join(root, "ui", file)), { headers: {
    "Content-Type": type + "; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; img-src blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    "Cache-Control": "no-store",
  } });
}

export function desktopService({ root, ui, api: forward, temp, media, notify, speech, senses }) {
  let variants;
  let splitter;
  const chosen = senses && senseCache({
    path: senses,
    send: questions => forward(new Request(libraryOrigin + api.wordSenses, {
      method: "POST", body: JSON.stringify(questions), signal: AbortSignal.timeout(30000),
    })),
  });
  const subtitles = speech && subtitleService({
    temp, ...speech,
    async available(signal) {
      const result = await handle(new Request(libraryOrigin + api.speech + "?ready", {
        method: "POST", signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      }));
      return result.status === 204;
    },
    async recognize(audio, signal) {
      const result = await handle(new Request(libraryOrigin + api.speech, {
        method: "POST", body: audio, signal, headers: { "Content-Type": "audio/ogg" },
      }));
      if (!result.ok) throw new Error("Speech HTTP " + result.status);
      return azureWords(await result.json());
    },
    async suggest(parts, signal) {
      const result = await handle(new Request(libraryOrigin + api.subtitleBreaks, {
        method: "POST", body: JSON.stringify(parts), signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
      }));
      if (!result.ok) throw new Error("Subtitle grouping unavailable");
      return result.json();
    },
  });
  async function handle(request) {
    if (!trusted(request.url)) return new Response(null, { status: 403 });
    const path = new URL(request.url).pathname;
    if (path.startsWith("/__mining/")) return media.handle(request);
    if (request.method === "GET") return asset(root, path, ui);
    if (chosen && path === api.wordSenses) return chosen(await request.json());
    return forward(request);
  }

  async function ask(questions) {
    const response = await handle(new Request(libraryOrigin + api.wordSenses, { method: "POST", body: JSON.stringify(questions) }));
    if (!response.ok) throw new Error("Word senses HTTP " + response.status);
    return response.json();
  }

  async function fromYoutube(url, message) {
    if (!youtubePage(url)) return { error: "このページからは利用できません。" };
    const id = new URL(url).searchParams.get("v");
    if (subtitles && id && message?.kind === "subtitles" && message.id === id && new URL(url).pathname === "/watch")
      return subtitles.request(message);
    if (message?.kind === "lookup" && typeof message.text === "string") {
      const entry = await findEntry(message.text, async n => JSON.parse(await readFile(join(root, "ui/assets/dict", n + ".json"), "utf8")));
      if (message.text.length <= 100) {
        const body = JSON.stringify([miningLookup(message.text, entry, "youtube:" + id)]);
        void handle(new Request(libraryOrigin + api.events, { method: "POST", body })).catch(() => undefined);
      }
      return { entry };
    }
    if (id && message?.kind === "mark" && message.id === id && wordStates.includes(message.mark?.status)) {
      const { word, reading, status } = message.mark;
      if (typeof word !== "string" || typeof reading !== "string" || word.length > 100 || reading.length > 100)
        return { error: "単語を確認してください。" };
      const result = await handle(new Request(libraryOrigin + api.wordChoice, {
        method: "POST", body: JSON.stringify({ word, reading, status }),
      }));
      if (!result.ok) return { error: result.status === 409 ? "読みを確認してください。" : "保存できませんでした。" };
      notify("marked");
      return { marked: true };
    }
    if (message?.kind === "split" || message?.kind === "refine") {
      const { texts, names = [] } = message;
      if (!Array.isArray(texts) || texts.length > 50 || texts.some(text => typeof text !== "string" || text.length > 2000) ||
        !Array.isArray(names) || names.length > 200 || names.some(name => typeof name !== "string" || name.length > 6))
        return { error: "字幕を確認してください。" };
      splitter ??= readFile(join(root, "ui/assets/dict/verbs.json"), "utf8").then(json => {
        const split = createSplitter(JSON.parse(json).stems);
        return { split, refine: createRefiner(split, ask) };
      });
      return { lines: await (await splitter)[message.kind](texts, names) };
    }
    if (message?.kind === "words") {
      const [response, progress] = await Promise.all([api.words, api.progress].map(path =>
        handle(new Request(libraryOrigin + path, { method: "POST" }))));
      if (!response.ok || !progress.ok) return { error: "単語帳を取得できませんでした。" };
      const entries = await response.json();
      if (root && !variants) variants = JSON.parse(await readFile(join(root, "ui/assets/heads/variants.json"), "utf8")).groups;
      const words = captionWords(entries, summarize(await progress.json()), variants && variantKeys(entries, variants));
      return { words: words.map(({ word, reading, status, choice }) => ({ word, reading, status, ...(choice && { choice }) })) };
    }
    if (id && message?.kind === "captions" && message.id === id) {
      const cues = await fetchCaptions(id, temp, AbortSignal.timeout(35000));
      return { cues };
    }
    if (id && message?.kind === "undoCreation" && message.source === "youtube:" + id) {
      const body = JSON.stringify({ receipt: message.receipt, source: message.source });
      const response = await handle(new Request(libraryOrigin + api.undoCreation, { method: "POST", body }));
      if (response.ok) notify();
      if (!response.ok && response.status !== 409) return { error: "保存を取り消せませんでした。" };
      return { removed: response.ok };
    }
    if (id && message?.kind === "save" && message.card?.origin?.source === "youtube:" + id &&
      message.audio?.type === "audio/webm" && message.image?.type === "image/jpeg" &&
      message.audio.data?.length + message.image.data?.length < 4 * (Math.ceil(maxCardBytes / 3) + 1)) {
      const body = cardForm(attachments(message));
      const response = await handle(new Request(libraryOrigin + api.create, { method: "POST", body }));
      if (!response.ok) return { error: "カードを保存できませんでした。" };
      const result = await response.json();
      if (result.added) notify();
      return result;
    }
    return { error: "動画と選択範囲を確認してください。" };
  }
  return { handle, fromYoutube, subtitles };
}
