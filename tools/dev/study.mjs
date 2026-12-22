import { loadEnv } from "vite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createEmptyCard, generatorParameters } from "ts-fsrs";
import { origin } from "../../worker/auth.ts";
import worker from "../../worker/index.ts";
import { api } from "../../src/contracts.ts";
import { memoryD1 } from "./d1.mjs";
import { answer } from "./http.mjs";
import { lines, picture, speech } from "./media.mjs";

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

export async function sampleLibrary(modelConfig = {}) {
  const fixture = studyFixture({ sample: true, modelConfig });
  await listening(fixture);
  return {
    close: fixture.close,
    async serve(req, res) {
      if (req.method !== "POST") return false;
      if (req.url === api.logout) {
        res.writeHead(204).end();
        return true;
      }
      if (!req.url.startsWith("/api/")) return false;
      if (req.url.startsWith(api.expressions) && modelConfig.ANTHROPIC_API_KEY &&
          (req.headers.origin !== "http://" + req.headers.host ||
            !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress))) {
        res.writeHead(403).end();
        return true;
      }
      await answer(req, res, origin, fixture.handle, { origin });
      return true;
    },
  };
}

export async function devStudy(server) {
  const library = await sampleLibrary(loadEnv(server.config.mode, process.cwd(), "ANTHROPIC_"));
  server.httpServer?.once("close", library.close);
  server.middlewares.use((req, res, next) =>
    library.serve(req, res).then(served => served || next(), next));
}
