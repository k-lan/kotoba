import { createServer, loadEnv } from "vite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createEmptyCard, generatorParameters } from "ts-fsrs";
import { origin } from "../../worker/auth.ts";
import worker from "../../worker/index.ts";
import { memoryD1 } from "./d1.mjs";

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
    ["この本はとても厚いです。", "厚い", "あつい\nthick\n\nThis book is very thick."],
    ["みんなで部屋を暖かく保つ。", "保つ", "たもつ\nto keep; to maintain\n\nWe all keep the room warm."],
    ["駅の付近に店が多い。", "付近", "ふきん\nneighbourhood; vicinity\n\nThere are many shops near the station."],
  ].entries()) {
    const id = "gen-sample" + i;
    db.sql.prepare("INSERT INTO cards(id,sentence,target,definition,created_ms) VALUES(?,?,?,?,?)").run(id, ja, target, definition, i);
    db.sql.prepare("INSERT INTO schedules VALUES(?,'listening',0,1,?,1)").run(id, JSON.stringify(createEmptyCard(new Date(1))));
    db.sql.prepare("UPDATE contexts SET source='generated' WHERE id=?").run(id);
  }
}

export function studyFixture({ sample = false, modelConfig = {} } = {}) {
  const bindings = Object.fromEntries(Object.entries(modelConfig).map(([name, value]) =>
    name in stored ? [stored[name], { get: async () => value }] : [name, value]));
  const DB = memoryD1();
  const packs = new Map();
  const MEDIA = {
    put(key, bytes) { packs.set(key, bytes); },
    delete(key) { packs.delete(key); },
    get(key, { range }) {
      const pack = packs.get(key);
      return pack && { body: pack.slice(range.offset, range.offset + range.length) };
    },
  };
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
    close() {
      packs.clear();
      DB.sql.close();
    },
    handle(request) {
      request.headers.set("Cookie", "__Host-kotoba=" + token);
      return worker.fetch(request, { DB, MEDIA, ...bindings });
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

export function hostedStudy(address, key) {
  const { origin: home, protocol, hostname } = new URL(address);
  if (protocol !== "https:" || !/^[a-z0-9-]+-kotoba\.[a-z0-9-]+\.workers\.dev$/.test(hostname))
    throw new Error("KOTOBA_PREVIEW_URL must be a Kotoba Preview address");
  if (!key) throw new Error("Set KOTOBA_PREVIEW_KEY");
  return {
    close() {},
    async handle(request) {
      const { pathname, search } = new URL(request.url);
      const headers = { Authorization: "Bearer " + key };
      const type = request.headers.get("Content-Type");
      if (type) headers["Content-Type"] = type;
      const response = await fetch(home + pathname + search, { method: "POST", headers, body: await request.arrayBuffer(), redirect: "error" });
      const kept = new Headers(response.headers);
      for (const name of ["Content-Encoding", "Content-Length", "Transfer-Encoding"]) kept.delete(name);
      return new Response(response.body, { status: response.status, headers: kept });
    },
  };
}

export async function devStudy(server) {
  const shared = server.config.mode === "shared";
  const modelConfig = shared ? {} : loadEnv(server.config.mode, process.cwd(), "ANTHROPIC_");
  const hosted = shared ? loadEnv(server.config.mode, process.cwd(), "KOTOBA_PREVIEW_") : {};
  const fixture = hosted.KOTOBA_PREVIEW_URL ? hostedStudy(hosted.KOTOBA_PREVIEW_URL, hosted.KOTOBA_PREVIEW_KEY)
    : shared ? await sharedStudy() : studyFixture({ sample: true, modelConfig });
  server.httpServer?.once("close", fixture.close);
  server.middlewares.use(async (req, res, next) => {
    if (req.method !== "POST") return next();
    if (req.url === "/logout") return res.writeHead(204).end();
    if (!req.url.startsWith("/api/")) return next();
    if ((shared || req.url.startsWith("/api/expressions") && modelConfig.ANTHROPIC_API_KEY) &&
        (req.headers.origin !== "http://" + req.headers.host ||
          !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress))) {
      return res.writeHead(403).end();
    }
    try {
      const response = await fixture.handle(new Request(origin + req.url, {
        method: "POST", headers: { ...req.headers, origin }, body: req, duplex: "half",
      }));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) { next(error); }
  });
}
