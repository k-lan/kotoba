import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, rmSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { inspect, trackResponse } from "./media.mjs";
import { fetchCaptions, youtube } from "./youtube.mjs";

const loopback = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const maxBytes = 8 * 1024 ** 3;

export function allowed(req, site) {
  const { host, origin } = req.headers;
  if (!loopback.has(req.socket.remoteAddress)) return false;
  if (site) {
    if (host !== "127.0.0.1:47183" || origin !== site) return false;
    if (req.method === "OPTIONS") return true;
  } else {
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return false;
    if (origin !== (req.socket.encrypted ? "https://" : "http://") + host) return false;
  }
  return req.method === "POST" && req.headers["x-kotoba"] === "mining";
}

export function miningServer(server, site) {
  const sessions = new Map();
  const root = join(process.cwd(), "private");

  function close(id) {
    const session = sessions.get(id);
    if (!session) return;
    sessions.delete(id);
    clearTimeout(session.timer);
    rmSync(session.dir, { recursive: true, force: true });
  }

  function cleanup() {
    for (const id of sessions.keys()) close(id);
    process.off("exit", cleanup);
  }
  process.on("exit", cleanup);
  server?.once("close", cleanup);

  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    function fail(status, message) {
      if (res.headersSent) return res.destroy();
      res.statusCode = status;
      res.end(message);
    }
    if (!allowed(req, site)) return fail(403, "この接続は許可されていません。");
    if (site) {
      res.setHeader("Access-Control-Allow-Origin", site);
      res.setHeader("Access-Control-Allow-Headers", "X-Kotoba, Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "POST");
      if (req.method === "OPTIONS") return res.end();
    }
    const controller = new AbortController();
    const { signal } = controller;
    res.on("close", () => controller.abort());
    let error = "動画を読み込めません。ファイルと空き容量を確認してください。";
    try {
      const { pathname, searchParams: query } = new URL(req.url, "http://localhost");
      const [, action, id] = pathname.split("/");
      if (action === "captions") {
        if (!/^\/captions\/[\w-]{11}$/.test(pathname)) return fail(400, "動画IDを確認してください。");
        error = "字幕を取得できません。YouTubeの字幕をオンにするか、字幕ファイルを追加してください。";
        const cues = await fetchCaptions(id, root, signal);
        res.setHeader("Content-Type", "application/json");
        return res.end(JSON.stringify(cues));
      }
      if (action === "open" || action === "youtube") {
        const online = action === "youtube";
        if (online && !/^\/youtube\/[\w-]{11}$/.test(pathname))
          return fail(400, "YouTubeの動画リンクを確認してください。");
        const size = Number(req.headers["content-length"]);
        if (!online && !(size > 0 && size <= maxBytes)) return fail(413, "8GiB以下のMKVを選択してください。");
        await mkdir(root, { recursive: true });
        const dir = await mkdtemp(join(root, "mining-"));
        const file = join(dir, "video.mkv");
        const key = randomUUID();
        const timer = setTimeout(() => close(key), 3 * 60 * 60 * 1000).unref();
        const session = { file, dir, timer };
        sessions.set(key, session);
        try {
          let imported;
          if (online) {
            error = "動画を取得できません。公開済みの動画か、接続とyt-dlpのバージョンを確認してください。";
            imported = await youtube(id, dir, signal, maxBytes);
          } else {
            await pipeline(req, createWriteStream(file), { signal });
          }
          session.info = await inspect(file, signal);
          if (imported) {
            session.info.audio[0].language = imported.language ?? "und";
            if (imported.track) session.info.subtitles.unshift(imported.track);
          }
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ id: key, title: imported?.title, ...session.info }));
        } catch (e) {
          close(key);
          throw e;
        }
        return;
      }
      if (action === "close") {
        close(id);
        return res.end();
      }
      const session = sessions.get(id);
      if (!session?.info) return fail(410, "動画をもう一度開いてください。");
      session.timer.refresh();
      const result = await trackResponse(session, action, query, signal);
      if (result.video) {
        try {
          res.setHeader("Content-Type", "video/mp4");
          await pipeline(createReadStream(result.video), res, { signal });
        } finally {
          await rm(result.video, { force: true });
        }
      } else {
        res.statusCode = result.status;
        res.setHeader("Content-Type", result.headers.get("Content-Type"));
        res.end(Buffer.from(await result.arrayBuffer()));
      }
    } catch (e) {
      if (signal.aborted) return;
      if (e.code === "ENOENT" && e.path === "yt-dlp")
        return fail(422, "YouTubeにはyt-dlpが必要です。インストール後にヘルパーを再起動してください。");
      fail(422, e.code === "ENOENT" && ["ffprobe", "ffmpeg"].includes(e.path) ?
        "FFmpegとffprobeをインストールし、再起動してください。" : error);
    }
  };
}
