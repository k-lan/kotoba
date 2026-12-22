import { randomUUID } from "node:crypto";
import { createReadStream, statSync } from "node:fs";
import { stat, mkdtemp, rm } from "node:fs/promises";
import { join, basename } from "node:path";
import { Readable } from "node:stream";
import { inspect, trackResponse } from "../mining/media.mjs";

export function fileResponse(path, { headers }) {
  const { size } = statSync(path);
  const range = /^bytes=(\d+)-(\d*)$/.exec(headers.get("Range") ?? "");
  const start = Number(range?.[1] ?? 0);
  const end = Math.min(Number(range?.[2] || size - 1), size - 1);
  if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + size } });
  return new Response(Readable.toWeb(createReadStream(path, { start, end })), {
    status: range ? 206 : 200,
    headers: {
      "Accept-Ranges": "bytes", "Content-Type": "video/mp4", "Content-Length": String(end - start + 1),
      ...(range && { "Content-Range": "bytes " + start + "-" + end + "/" + size }),
    },
  });
}

export function desktopMedia(root) {
  const sessions = new Map();

  async function close(id) {
    const entry = sessions.get(id);
    if (!entry) return;
    sessions.delete(id);
    entry.controller.abort();
    await rm(entry.dir, { recursive: true, force: true });
  }

  async function open(file) {
    if (typeof file !== "string" || !/\.mkv$/i.test(file) || !(await stat(file)).isFile())
      throw new Error("MKVファイルを選択してください。");
    const id = randomUUID();
    const dir = await mkdtemp(join(root, "movie-"));
    const controller = new AbortController();
    try {
      const info = await inspect(file, controller.signal);
      sessions.set(id, { file, dir, controller, info });
      return { id, ...info };
    } catch (error) {
      await rm(dir, { recursive: true, force: true });
      throw new Error(error.code === "ENOENT" ? "ffprobeをインストールしてください。" : "動画を読み込めません。");
    }
  }

  async function handle(request) {
    const { pathname, searchParams } = new URL(request.url);
    const [, , action, id, name] = pathname.split("/");
    const entry = sessions.get(id);
    if (!entry) return new Response("動画をもう一度開いてください。", { status: 410 });
    if (action === "stream" && entry.video && basename(entry.video) === name && request.method === "GET")
      return fileResponse(entry.video, request);
    if (request.method !== "POST") return new Response(null, { status: 405 });
    if (action === "close") {
      await close(id);
      return new Response(null, { status: 204 });
    }
    const signal = AbortSignal.any([request.signal, entry.controller.signal]);
    const result = await trackResponse(entry, action, searchParams, signal);
    if (!result.video) return result;
    if (entry.video) await rm(entry.video, { force: true });
    entry.video = result.video;
    return Response.json("/__mining/stream/" + id + "/" + basename(entry.video));
  }
  return { open, handle, clear: () => Promise.all([...sessions.keys()].map(close)) };
}
