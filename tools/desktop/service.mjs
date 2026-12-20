import { findEntry, miningLookup } from "../../src/features/mining/dictionary.ts";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { library } from "../local-study.mjs";
import { fetchCaptions } from "../mining/youtube.mjs";
import { attachments } from "../../src/extension/bridge.ts";
import { cardForm } from "../../src/features/study/index.ts";
import { libraryOrigin, trusted, youtubePage } from "./policy.mjs";

async function asset(root, path) {
  const file = ["/", "/review", "/mine"].includes(path) ? "/index.html" : path;
  if (file !== "/index.html" && file !== "/assets/heads/credits.txt" && file !== "/assets/heads/initials.json" &&
    !/^\/assets\/(dict|heads)\/\d{1,3}\.json$/.test(file) &&
    !/^\/assets\/[\w-]+(?:\.data-[\w-]+)?\.(css|js)$/.test(file))
    return new Response(null, { status: 404 });
  const type = file.endsWith(".txt") ? "text/plain" : file.endsWith(".json") ? "application/json" : file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html";
  return new Response(await readFile(join(root, "ui", file)), { headers: {
    "Content-Type": type + "; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; img-src blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    "Cache-Control": "no-store",
  } });
}

export function desktopService({ root, data, temp, media, notify }) {
  const store = library(join(data, "library.sqlite"), join(root, "migrations"));
  async function handle(request) {
    if (!trusted(request.url)) return new Response(null, { status: 403 });
    const path = new URL(request.url).pathname;
    if (path.startsWith("/__mining/")) return media.handle(request);
    if (request.method === "GET") return asset(root, path);
    if (path === "/api/create" && request.method === "POST") {
      const body = await request.arrayBuffer();
      const headers = new Headers(request.headers);
      headers.set("Content-Length", String(body.byteLength));
      request = new Request(request.url, { method: "POST", headers, body });
    }
    return await store.handle(request) ?? new Response(null, { status: 404 });
  }

  async function fromYoutube(url, message) {
    if (!youtubePage(url)) return { error: "このページからは利用できません。" };
    const id = new URL(url).searchParams.get("v");
    if (message?.kind === "lookup" && typeof message.text === "string") {
      const entry = await findEntry(message.text, async n => JSON.parse(await readFile(join(root, "ui/assets/dict", n + ".json"), "utf8")));
      if (message.text.length <= 100) {
        const body = JSON.stringify([miningLookup(message.text, entry, "youtube:" + id)]);
        await handle(new Request(libraryOrigin + "/api/events", { method: "POST", body }));
      }
      return { entry };
    }
    if (message?.kind === "words") {
      const response = await handle(new Request(libraryOrigin + "/api/words", { method: "POST" }));
      return { words: await response.json() };
    }
    if (id && message?.kind === "captions" && message.id === id) {
      const cues = await fetchCaptions(id, temp, AbortSignal.timeout(35000));
      return { cues };
    }
    if (id && message?.kind === "undoCreation" && message.source === "youtube:" + id) {
      const body = JSON.stringify({ receipt: message.receipt, source: message.source });
      const response = await handle(new Request(libraryOrigin + "/api/create/undo", { method: "POST", body }));
      if (response.ok) notify();
      return { removed: response.ok };
    }
    if (id && message?.kind === "save" && message.card?.origin?.source === "youtube:" + id &&
      message.audio?.type === "audio/webm" && message.image?.type === "image/jpeg" &&
      message.audio.data?.length + message.image.data?.length < 12 * 1024 ** 2) {
      const body = cardForm(attachments(message));
      const response = await handle(new Request(libraryOrigin + "/api/create", { method: "POST", body }));
      if (!response.ok) return { error: "カードを保存できませんでした。" };
      const result = await response.json();
      if (result.added) notify();
      return result;
    }
    return { error: "動画と選択範囲を確認してください。" };
  }
  return { handle, fromYoutube, close: store.close, importVocabulary: store.importVocabulary };
}
