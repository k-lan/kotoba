import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { desktopMedia } from "../desktop/media.mjs";
import { answer } from "./http.mjs";

function bridge() {
  window.kotoba = {
    onLogin: () => () => {},
    login: async () => true,
    listen: () => () => {},
    navigate: () => alert("YouTube runs in the desktop app: ./run control open app"),
    async open(file) {
      const response = await fetch("/__mining/open", { method: "POST", body: file });
      if (!response.ok) throw new Error(await response.text());
      return response.json();
    },
  };
}

export function browserMining() {
  return {
    name: "browser-mining",
    apply: "serve",
    transformIndexHtml: () => [{ tag: "script", children: "(" + bridge + ")()", injectTo: "head-prepend" }],
    async configureServer(server) {
      const temp = await mkdtemp(join(tmpdir(), "kotoba-mine-"));
      const media = desktopMedia(temp);
      server.httpServer?.once("close", () => rm(temp, { recursive: true, force: true }));
      async function handle(req, res) {
        if (req.headers["sec-fetch-site"] !== "same-origin") return res.writeHead(403).end();
        if (req.url !== "/__mining/open") return answer(req, res, "http://localhost", media.handle);
        const file = join(temp, randomUUID() + ".mkv");
        await pipeline(req, createWriteStream(file));
        try {
          const info = JSON.stringify(await media.open(file));
          res.writeHead(200, { "Content-Type": "application/json" }).end(info);
        } catch (error) {
          res.writeHead(422, { "Content-Type": "text/plain; charset=utf-8" }).end(error.message);
        }
      }
      server.middlewares.use((req, res, next) => {
        if (!req.url.startsWith("/__mining/")) return next();
        handle(req, res).catch(next);
      });
    },
  };
}
