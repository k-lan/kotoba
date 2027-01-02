import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { parseArgs } from "node:util";
import electron from "electron";
import { createServer as createVite } from "vite";
import { fileResponse } from "../desktop/media.mjs";
import { answer } from "./http.mjs";
import { sampleMedia, timedText } from "./media.mjs";
import { sampleLibrary } from "./study.mjs";
import { sampleUpdate } from "./update.mjs";

const video = `<!doctype html><html lang="ja"><meta charset="utf-8"><title>Sample video</title>
<body style="margin:0;background:#0f0f0f"><div id="movie_player" class="html5-video-player" style="position:relative;width:100vw;height:100vh">
<video class="html5-main-video" src="/sample.mp4" style="width:100%;height:100%"></video></div>`;

const netflix = `<!doctype html><html lang="ja"><meta charset="utf-8"><title>Netflix</title>
<body style="margin:0;background:#000"><div data-uia="player" class="active" style="position:relative;width:100vw;height:100vh">
<video src="/sample.mp4" style="width:100%;height:100%"></video><div data-uia="video-title"><h4>見本の番組</h4><span>第1話</span></div></div>
<script>
const video = document.querySelector("video");
JSON.parse(JSON.stringify({ result: { movieId: 81234567, timedtexttracks: [{ language: "ja", rawTrackType: "closedcaptions",
  ttDownloadables: { "imsc1.1": { urls: [{ url: "https://sample.nflxvideo.net/?o=1" }] } } }] } }));
window.netflix = { appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer: {
  getAllPlayerSessionIds: () => ["watch-1"], getVideoPlayerBySessionId: () => ({ seek(ms) { video.currentTime = ms / 1000; } }),
} }) } } } };
</script>`;

const { values, positionals: [kind = "app"] } = parseArgs({
  allowPositionals: true,
  options: { live: { type: "boolean" }, hidden: { type: "boolean" }, phone: { type: "boolean" }, size: { type: "string" }, slow: { type: "boolean" }, update: { type: "boolean" } },
});
const dir = await mkdtemp(join(tmpdir(), "kotoba-app-"));
const state = resolve(".build/control");
const { mkv, mp4, path } = kind === "app" ? await sampleMedia(join(dir, "media")) : {};

async function desktop() {
  const library = await sampleLibrary();
  const server = createServer(async (req, res) => {
    try {
      if (values.slow && /^\/api\/(words|progress)\b/.test(req.url)) await wait(3000);
      if (await library.serve(req, res)) return;
      if (req.url === "/youtube/sample.mp4")
        return await answer(req, res, "http://localhost", async request => fileResponse(mp4, request));
      if (req.url === "/netflix.xml") return res.writeHead(200, { "Content-Type": "text/xml; charset=utf-8" }).end(timedText);
      const page = /^\/youtube\/watch\/\d/.test(req.url) ? netflix : req.url.startsWith("/youtube/") ? video : "";
      res.writeHead(page ? 200 : 404, { "Content-Type": "text/html; charset=utf-8" }).end(page);
    } catch (error) {
      console.error(error);
      res.writeHead(500).end();
    }
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  return {
    origin: "http://127.0.0.1:" + server.address().port,
    async close() {
      server.closeAllConnections();
      server.close();
      library.close();
    },
  };
}

async function web() {
  const server = await createVite({ mode: "sample", logLevel: "error" });
  await server.listen();
  return { origin: "http://127.0.0.1:" + server.httpServer.address().port, close: () => server.close() };
}

const { origin, close } = await (kind === "app" ? desktop : web)();
await rm(state, { recursive: true, force: true });
await mkdir(state, { recursive: true });
if (values.update) {
  const { build, commit } = await sampleUpdate(join(dir, "update"), join(state, "updated.log"), 2);
  await commit({ "main.mjs": "2" });
  await writeFile(".build/desktop/stage/build.json", JSON.stringify(build));
}
const linux = process.platform === "linux";
const [program, ...before] = linux && !process.env.DISPLAY ? ["xvfb-run", "-a", electron] : [electron];
const child = spawn(program, [
  ...before, ...(linux ? ["--no-sandbox"] : []),
  "--remote-debugging-port=0", "--user-data-dir=" + join(dir, "profile"), "tools/dev/electron.cjs",
], {
  detached: true, stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, KOTOBA_DEV: JSON.stringify({
    ...values, library: origin, path, site: kind === "app" ? undefined : origin + "/", errors: join(state, "errors.log"),
  }) },
});
let output = "";
function listen(data) {
  process.stderr.write(data);
  if (output === undefined) return;
  output += data;
  const port = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(output)?.[1];
  if (!port) return;
  output = undefined;
  void writeFile(join(state, "session.json"), JSON.stringify({
    kind, pid: process.pid, port: Number(port), origin, mkv, live: !!values.live,
  }));
}
child.stdout.on("data", listen);
child.stderr.on("data", listen);
if (mkv) console.log("Sample video: " + mkv);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.removeAllListeners(signal);
  process.on(signal, () => process.kill(-child.pid, "SIGTERM"));
}
await once(child, "exit");
await close();
await rm(join(state, "session.json"), { force: true });
await rm(dir, { recursive: true, force: true, maxRetries: 5 });
process.exit();
