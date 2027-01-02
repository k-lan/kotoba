import { captionWords, variantKeys } from "../../src/features/vocabulary/coverage.ts";
import { summarize } from "../../src/features/vocabulary/learning.ts";
import { api, wordStates, maxCardBytes, pagePaths } from "../../src/contracts.ts";
import { findEntry, miningLookup } from "../../src/features/mining/dictionary.ts";
import { studyTime } from "../../src/features/mining/time.ts";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { createSplitter } from "../../src/features/vocabulary/split.ts";
import { commonTerms } from "../../src/features/vocabulary/common.ts";
import { createRefiner } from "../../src/features/vocabulary/doubts.ts";
import { captionLibrary } from "./captions.mjs";
import { senseCache } from "./senses.mjs";
import { subtitleService } from "./subtitles.mjs";
import { attachments } from "../../src/youtube/bridge.ts";
import { cardForm } from "../../src/features/study/index.ts";
import { interfaceFile } from "./interface.mjs";
import { textType } from "../../worker/reply.ts";
import { fetchNetflix, netflixFile } from "../mining/netflix.mjs";
import { libraryOrigin, playerPage, trusted, validId } from "./policy.mjs";

async function asset(root, path, ui) {
  const file = pagePaths.includes(path) ? "/index.html" : path;
  if (file !== "/index.html" && !/^\/assets\/(dict\/(verbs|\d{1,3})\.json|heads\/(credits\.txt|(initials|variants|\d{1,3})\.json))$/.test(file) &&
    !/^\/assets\/[\w-]+\.data-[\w-]+\.js$/.test(file) &&
    !(file.startsWith("/assets/") && interfaceFile(file.slice(8))))
    return new Response(null, { status: 404 });
  return new Response(ui?.get(file) ?? await readFile(join(root, "ui", file)), { headers: {
    "Content-Type": textType(file),
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; img-src blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    "Cache-Control": "no-store",
  } });
}

export function desktopService({ root, ui, api: forward, temp, media, notify, speech, senses, captions }) {
  let variants;
  let splitter;
  let common;
  const watched = captionLibrary({ folder: captions, temp });
  const dictionary = async name => JSON.parse(await readFile(join(root, "ui/assets", name + ".json"), "utf8"));
  const request = (path, body, options) => new Request(libraryOrigin + path, { method: "POST", body, ...options });
  const post = (path, data, options) => handle(request(path, JSON.stringify(data), options));
  const chosen = senses && senseCache({
    path: senses,
    send: questions => forward(request(api.wordSenses, JSON.stringify(questions), { signal: AbortSignal.timeout(30000) })),
  });
  const subtitles = speech && subtitleService({
    temp, ...speech,
    async available(signal) {
      const result = await post(api.speech + "?ready", undefined, { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) });
      return result.status === 204;
    },
    async recognize(audio, signal) {
      const result = await handle(request(api.speech, audio, { signal, headers: { "Content-Type": "audio/ogg" } }));
      if (!result.ok) throw new Error("Speech HTTP " + result.status);
      return result.json();
    },
    async suggest(section, signal) {
      const result = await post(api.subtitleLines, section, { signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]) });
      if (result.status === 502) return null;
      if (!result.ok) throw new Error("Subtitle grouping HTTP " + result.status);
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
    const response = await post(api.wordSenses, questions);
    if (!response.ok) throw new Error("Word senses HTTP " + response.status);
    return response.json();
  }

  async function fromPlayer(url, message) {
    const page = playerPage(url);
    if (!page) return { error: "このページからは利用できません。" };
    const { site, id } = page;
    const source = site + ":" + id;
    if (subtitles && id && site === "youtube" && message?.kind === "subtitles" && message.id === id && new URL(url).pathname === "/watch")
      return subtitles.request(message);
    if (message?.kind === "lookup" && typeof message.text === "string") {
      const entry = await findEntry(message.text, n => dictionary("dict/" + n));
      if (message.text.length <= 100)
        void post(api.events, [miningLookup(message.text, entry, source)]).catch(() => undefined);
      return { entry };
    }
    if (message?.kind === "time") {
      const { id: video, activity, ms } = message;
      if (!validId(site, video) || !["watching", "mining"].includes(activity) || !(ms >= 1000 && ms <= 120000))
        return { error: "時間を記録できません。" };
      const result = await post(api.events, [studyTime(activity, ms, site + ":" + video)]);
      return result.ok ? { timed: true } : { error: "時間を記録できません。" };
    }
    if (message?.kind === "dictionary" && typeof message.text === "string" && message.text && message.text.length <= 100) {
      notify("dictionary", message.text);
      return { opened: true };
    }
    if (id && message?.kind === "mark" && message.id === id && wordStates.includes(message.mark?.status)) {
      const { word, reading, status } = message.mark;
      if (typeof word !== "string" || typeof reading !== "string" || word.length > 100 || reading.length > 100)
        return { error: "単語を確認してください。" };
      const result = await post(api.wordChoice, { word, reading, status });
      if (!result.ok) return { error: result.status === 409 ? "読みを確認してください。" : "保存できませんでした。" };
      notify("marked");
      return { marked: true };
    }
    if (message?.kind === "split" || message?.kind === "refine") {
      const { texts, names = [] } = message;
      if (!Array.isArray(texts) || texts.length > 50 || texts.some(text => typeof text !== "string" || text.length > 2000) ||
        !Array.isArray(names) || names.length > 200 || names.some(name => typeof name !== "string" || name.length > 6))
        return { error: "字幕を確認してください。" };
      splitter ??= dictionary("dict/verbs").then(({ stems }) => {
        const split = createSplitter(stems);
        return { split, refine: createRefiner(split, ask) };
      });
      return { lines: await (await splitter)[message.kind](texts, names) };
    }
    if (message?.kind === "common") return { common: await (common ??= commonTerms()) };
    if (message?.kind === "words") {
      const [response, progress] = await Promise.all([post(api.words), post(api.progress)]);
      if (!response.ok || !progress.ok) return { error: "単語帳を取得できませんでした。" };
      const entries = await response.json();
      if (root && !variants) ({ groups: variants } = await dictionary("heads/variants"));
      const words = captionWords(entries, summarize(await progress.json()), variants && variantKeys(entries, variants));
      return { words: words.map(({ word, reading, status, choice }) => ({ word, reading, status, ...(choice && { choice }) })) };
    }
    if (id && message?.kind === "captions" && message.id === id) {
      const signal = AbortSignal.timeout(35000);
      if (site === "youtube") return { cues: await watched(id, signal) };
      if (!validId(site, id) || !netflixFile(message.url)) return { error: "字幕を取得できません。" };
      return { cues: await watched("netflix-" + id, signal, () => fetchNetflix(message.url, signal)) };
    }
    if (id && message?.kind === "undoCreation" && message.source === source) {
      const response = await post(api.undoCreation, { receipt: message.receipt, source: message.source });
      if (response.ok) notify();
      if (!response.ok && response.status !== 409) return { error: "保存を取り消せませんでした。" };
      return { removed: response.ok };
    }
    if (id && message?.kind === "save" && message.card?.origin?.source === source && (site === "netflix" ? !message.audio && !message.image :
      message.audio?.type === "audio/webm" && message.image?.type === "image/jpeg" &&
      message.audio.data?.length + message.image.data?.length < 4 * (Math.ceil(maxCardBytes / 3) + 1))) {
      const response = await handle(request(api.create, cardForm(attachments(message))));
      if (!response.ok) return { error: "カードを保存できませんでした。" };
      const result = await response.json();
      if (result.added) notify();
      return result;
    }
    return { error: "動画と選択範囲を確認してください。" };
  }
  return { handle, fromPlayer, subtitles };
}
