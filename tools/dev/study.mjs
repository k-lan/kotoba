import { createServer, loadEnv } from "vite";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { readdirSync, readFileSync } from "node:fs";
import { createEmptyCard, generatorParameters } from "ts-fsrs";
import { origin } from "../../worker/auth.ts";
import worker, { serve } from "../../worker/index.ts";
import { previews } from "../../previews.ts";
import { previewStorage } from "./remote.mjs";
import { api } from "../../src/contracts.ts";
import { memoryD1 } from "./d1.mjs";
import { answer } from "./http.mjs";
import { headwords } from "../headwords.mjs";
import { shards } from "../dictionary.mjs";
import { hum, lines, picture, speech, spoken } from "./media.mjs";

const stored = { ANTHROPIC_API_KEY: "ANTHROPIC_KEY", AZURE_SPEECH_KEY: "AZURE_KEY" };

function examples(db) {
  for (const [word, reading, suffix] of [["朝", "あさ", "になった。"], ["雨", "あめ", "が降っている。"]]) {
    const detail = [word, reading, "", "", "", ""];
    db.sql.prepare("INSERT INTO vocabulary VALUES(?,?,?,'KNOWN')").run(word, word, reading);
    db.sql.prepare("INSERT INTO cards(id,sentence,target,created_ms) VALUES(?,?,?,0)").run(word, word + suffix, word);
    db.sql.prepare("INSERT INTO schedules VALUES(?,'reading',0,1,?,0)").run(word, JSON.stringify(createEmptyCard(new Date(1))));
    db.sql.prepare("INSERT INTO lookup_details VALUES(?,?)").run(word, JSON.stringify([[detail, suffix], [detail]]));
  }
}

function waiting(db) {
  for (const [i, [ja, target, definition]] of [
    ["この本はとても厚いです。", "厚い", "あつい\nthick"],
    ["みんなで部屋を暖かく保つ。", "保つ", "たもつ\nto keep; to maintain"],
    ["駅の付近に店が多い。", "付近", "ふきん\nneighbourhood; vicinity"],
    ["申し込みには下の紙を用いてください。", "用いる", "もちいる\nto use; to make use of"],
  ].entries()) {
    const id = "gen-sample" + i;
    db.sql.prepare("INSERT INTO cards(id,sentence,target,definition,created_ms) VALUES(?,?,?,?,?)").run(id, ja, target, definition, i);
    db.sql.prepare("INSERT INTO schedules VALUES(?,'listening',0,1,?,1)").run(id, JSON.stringify(createEmptyCard(new Date(1))));
    db.sql.prepare("UPDATE contexts SET source='generated' WHERE id=?").run(id);
  }
  db.sql.prepare("INSERT INTO observations(id,session,kind,at_ms,payload) VALUES('generatedOrder','generated','generatedOrder',1,?)")
    .run(JSON.stringify({ order: ["gen-sample3"], pairs: [], judged: [], written: ["gen-sample3"] }));
}

function suggested() {
  const base = { episodes: 1, minutes: 0, genres: [], tags: [], rating: 80, speed: 300, at: 1 };
  const videos = [
    { ...base, id: 1, kind: "youtube", title: "雨の朝に散歩する", channel: "見本チャンネル", video: "sample_A-12", minutes: 12, words: [[60, "朝 雨"], [3, "傘"], [1, "散歩"]] },
    { ...base, id: 2, kind: "anime", title: "見本の空", episodes: 12, minutes: 24, genres: [14], words: [[50, "朝 雨"], [3, "魔法"], [2, "剣士"]] },
    { ...base, id: 3, kind: "drama", title: "駅前の食堂", episodes: 10, minutes: 45, speed: 400, words: [[50, "朝 雨"], [5, "厨房"], [4, "常連"]] },
    { ...base, id: 4, kind: "film", title: "静かな港", minutes: 110, speed: 240, words: [[50, "朝 雨"], [1, "漁師"]] },
    { ...base, id: 5, kind: "anime", title: "見本の海", episodes: 24, minutes: 24, genres: [14], words: [[50, "朝 雨"], [4, "航海"], [1, "帆"]] },
    { ...base, id: 6, kind: "film", title: "法廷の夜", minutes: 130, words: [[40, "朝 雨"], [9, "弁護士"], [8, "証言"]] },
  ];
  return [
    ["suggestions/shelf.json", JSON.stringify({ videos, next: {}, seen: [], similar: [], expanded: [] })],
    ...videos.map(({ id }) => ["suggestions/cover/" + id, picture(id % 3)]),
  ];
}

export function dictionaryAssets() {
  let heads;
  let words;
  return {
    async fetch(input) {
      const [, folder, page] = /^\/assets\/(heads|dict)\/(\d+)\.json$/.exec(new URL(input).pathname) ?? [];
      if (!folder) return new Response(null, { status: 404 });
      const body = folder === "dict" ? (words ??= shards())[page] : (await (heads ??= headwords())).get(Number(page)) ?? '{"entries":[]}';
      return body ? new Response(body) : new Response(null, { status: 404 });
    },
  };
}

export function studyFixture({ sample = false, modelConfig = {}, assets } = {}) {
  const bindings = Object.fromEntries(Object.entries(modelConfig).map(([name, value]) =>
    name in stored ? [stored[name], { get: async () => value }] : [name, value]));
  const DB = memoryD1();
  const packs = new Map();
  const MEDIA = {
    put(key, bytes) { packs.set(key, bytes); },
    delete(key) { packs.delete(key); },
    get(key, { range } = {}) {
      const pack = packs.get(key);
      if (!range) return pack && { body: pack, json: async () => JSON.parse(pack) };
      return pack && { body: pack.slice(range.offset, range.offset + range.length) };
    },
  };
  if (sample) for (const [key, value] of suggested()) packs.set(key, value);
  const token = crypto.randomUUID();
  try {
    const migrations = readdirSync("migrations").filter(name => name.endsWith(".sql")).sort();
    for (const file of migrations) {
      if (sample && file === "0007_intelligence.sql") examples(DB);
      DB.sql.exec(readFileSync("migrations/" + file, "utf8"));
    }
    if (sample) waiting(DB);
    DB.sql.prepare("INSERT INTO fsrs_models VALUES('sample','FSRS-6',?,'{}')").run(JSON.stringify(generatorParameters().w));
    DB.sql.exec("INSERT INTO owner VALUES(1,'sample','sample',0)");
    DB.sql.prepare("INSERT INTO sessions VALUES(?,?,?)")
      .run(createHash("sha256").update(token).digest("hex"), "sample", Number.MAX_SAFE_INTEGER);
  } catch (error) {
    DB.sql.close();
    throw error;
  }
  return {
    DB,
    MEDIA,
    close() {
      packs.clear();
      DB.sql.close();
    },
    handle(request) {
      request.headers.set("Cookie", "__Host-kotoba=" + token);
      return worker.fetch(request, { DB, MEDIA, ...(assets && { ASSETS: assets }), ...bindings });
    },
  };
}

async function sharedStudy() {
  const server = await createServer({ configFile: "tools/dev/shared/vite.config.mjs", mode: "development" });
  await server.listen();
  const local = server.resolvedUrls.local[0].slice(0, -1);
  return {
    close: () => server.close(),
    async handle(request) {
      const { pathname, search } = new URL(request.url);
      const headers = { origin: local };
      const type = request.headers.get("Content-Type");
      if (type) headers["Content-Type"] = type;
      return fetch(local + pathname + search, { method: "POST", headers, body: await request.arrayBuffer() });
    },
  };
}

function pronounced({ DB, MEDIA }) {
  const tokens = spoken.map(([word, reading, accent, meaning], i) => {
    const clip = "spoken" + i + ".wav";
    const audio = hum(reading, accent);
    MEDIA.put("v1/spoken/" + i, audio);
    DB.sql.prepare("INSERT INTO media(name,pack,start,bytes) VALUES(?,?,0,?)").run(clip, "spoken/" + i, audio.length);
    return [word, reading, accent, meaning, clip, ""];
  });
  DB.sql.prepare("INSERT INTO lookup_details VALUES('spoken',?)").run(JSON.stringify([tokens, []]));
}

async function listening(fixture) {
  for (const [i, { text, target, definition }] of lines.slice(0, 3).entries()) {
    const form = new FormData();
    for (const [name, value] of Object.entries({ ja: text, target, definition })) form.set(name, value);
    form.set("audio", new File([speech(i)], "sentence.mp3", { type: "audio/mpeg" }));
    form.set("image", new File([picture(i)], "sentence.png", { type: "image/png" }));
    const body = await new Response(form).blob();
    const response = await fixture.handle(new Request(origin + api.create, {
      method: "POST", body, headers: { Origin: origin, "Content-Type": body.type, "Content-Length": String(body.size) },
    }));
    if (!response.ok) throw new Error("Sample card " + i + " failed: " + response.status);
  }
}

function library(study, guarded) {
  return {
    close: study.close,
    async serve(req, res) {
      if (req.method !== "POST") return false;
      if (req.url === api.logout) {
        res.writeHead(204).end();
        return true;
      }
      if (!req.url.startsWith("/api/")) return false;
      if (guarded(req.url) && (req.headers.origin !== "http://" + req.headers.host ||
          !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress))) {
        res.writeHead(403).end();
        return true;
      }
      await answer(req, res, origin, study.handle, { origin });
      return true;
    },
  };
}

export async function sampleLibrary(modelConfig = {}) {
  const fixture = studyFixture({ sample: true, modelConfig, assets: dictionaryAssets() });
  await listening(fixture);
  pronounced(fixture);
  return library(fixture, url => url.startsWith(api.expressions) && modelConfig.ANTHROPIC_API_KEY);
}

export async function hostedStudy(address, key) {
  const { origin: home, protocol, hostname } = new URL(address);
  if (protocol !== "https:" || !/^[a-z0-9-]+-kotoba\.[a-z0-9-]+\.workers\.dev$/.test(hostname))
    throw new Error("The address in previews.ts must be a Kotoba Preview");
  const { DB, MEDIA } = previewStorage(home, key);
  await DB.prepare("SELECT 1").first();
  return {
    close() {},
    handle: request => serve(request, { DB, MEDIA }, () => undefined),
  };
}

function signedIn() {
  const { stdout } = spawnSync(resolve("node_modules/.bin/cf"), ["auth", "whoami"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  try { return JSON.parse(stdout).authenticated === true; }
  catch { return false; }
}

export async function chooseLibrary({ mode, key, modelConfig, address = previews.address, cloudflare = signedIn, direct = sharedStudy }) {
  const sample = async reason => ({ data: await sampleLibrary(modelConfig), shared: false, label: "sample deck in memory (" + reason + ")" });
  const preview = (study, label) => ({ data: library(study, () => true), shared: true, label });
  if (mode !== "development") return sample("requested");
  try {
    if (cloudflare()) return preview(await direct(), "shared preview data, through your Cloudflare sign-in");
    if (address) return preview(await hostedStudy(address, key), "shared preview data");
  } catch (error) { return sample("preview data is unavailable: " + error.message); }
  return sample("no preview access here");
}

export async function devStudy(server) {
  const { mode } = server.config;
  const modelConfig = loadEnv(mode, process.cwd(), "ANTHROPIC_");
  const { KOTOBA_PREVIEW_KEY: key } = loadEnv(mode, process.cwd(), "KOTOBA_PREVIEW_");
  const { data, label } = await chooseLibrary({ mode, key, modelConfig });
  server.config.logger.info("\n  Kotoba data: " + label);
  server.httpServer?.once("close", data.close);
  server.middlewares.use((req, res, next) =>
    data.serve(req, res).then(served => served || next(), next));
}
