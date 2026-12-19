import { progress, profile, sources, practice, forms } from "../worker/explorer.ts";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { createEmptyCard, generatorParameters } from "ts-fsrs";
import { database } from "./sqlite.mjs";
import { edit, home, media, rate, stats, today, undo } from "../worker/study.ts";
import { ingest, insight } from "../worker/intelligence.ts";
import { create, undoCreation } from "../worker/create.ts";

const migrations = ["0001_study", "0003_fsrs", "0004_host", "0005_lookup", "0006_review_time", "0007_intelligence", "0008_evidence"];

function examples(db) {
  for (const [word,reading,suffix] of [["朝","あさ","になった。"],["雨","あめ","が降っている。"]]) {
    const detail = [word,reading,"","","",""];
    db.sql.prepare("INSERT INTO vocabulary VALUES(?,?,?,'KNOWN')").run(word,word,reading);
    db.sql.prepare("INSERT INTO cards(id,sentence,target,created_ms) VALUES(?,?,?,0)").run(word,word+suffix,word);
    db.sql.prepare("INSERT INTO schedules VALUES(?,'reading',0,1,?,0)").run(word,JSON.stringify(createEmptyCard(new Date(1))));
    db.sql.prepare("INSERT INTO lookup_details VALUES(?,?)").run(word,JSON.stringify([[detail,suffix],[detail]]));
  }
}

function initialize(db, directory, sample) {
  const { sql } = db;
  const version = sql.prepare("PRAGMA user_version").get().user_version;
  if (version > migrations.length) throw new Error("This library requires a newer version of the app.");
  sql.exec("BEGIN");
  try {
    for (const name of migrations.slice(version)) {
      if (sample && name === "0007_intelligence") examples(db);
      sql.exec(readFileSync(join(directory, name + ".sql"), "utf8"));
    }
    if (!version) {
      sql.prepare("INSERT INTO fsrs_models VALUES('local','FSRS-6',?,'{}')").run(JSON.stringify(generatorParameters().w));
      sql.exec("CREATE TABLE recordings (key TEXT PRIMARY KEY, bytes BLOB NOT NULL)");
    }
    sql.exec("PRAGMA user_version=" + migrations.length);
    sql.exec("COMMIT");
  } catch (error) {
    sql.exec("ROLLBACK");
    throw error;
  }
}

export function library(path, directory, sample = false) {
  const db = database(path);
  try {
    initialize(db, directory, sample);
  } catch (error) {
    db.sql.close();
    throw error;
  }
  const bucket = {
    put(key, bytes) { db.sql.prepare("INSERT INTO recordings VALUES(?,?)").run(key, new Uint8Array(bytes)); },
    delete(key) { db.sql.prepare("DELETE FROM recordings WHERE key=?").run(key); },
    get(key, {range}) {
      const row = db.sql.prepare("SELECT substr(bytes,?,?) body FROM recordings WHERE key=?")
        .get(range.offset + 1, range.length, key);
      return row;
    },
  };
  const routes = new Map([
    ["/api/home",home],["/api/today",today],["/api/rate",rate],["/api/stats",stats],["/api/undo",undo],["/api/edit",edit],
    ["/api/events",ingest],["/api/word",insight],
    ["/api/progress",progress],["/api/forms",forms],["/api/practice",practice],
    ["/api/profile",profile],["/api/sources",sources],
    ["/api/create/undo", (db,request) => undoCreation(db,bucket,request)],
    ["/api/create", (db,request) => create(db,bucket,request)],
    ["/api/media", (db,request) => media(db,bucket,new URL(request.url).searchParams.get("name") ?? "")],
    ["/api/words",() => Response.json(db.sql.prepare("SELECT id,term word,reading,source_status status FROM vocabulary").all())],
    ["/logout",() => new Response(null,{status:204})],
  ]);
  return {
    close: () => db.sql.close(),
    importVocabulary(input) {
      const words = input?.WordList ?? input;
      if (!Array.isArray(words)) throw new Error("Missing word list");
      const insert = db.sql.prepare("INSERT INTO vocabulary VALUES(?,?,?,?) ON CONFLICT(term,reading) DO NOTHING");
      let added = 0;
      db.sql.exec("BEGIN");
      try {
        for (const word of words) {
          if (word?.del || word?.language !== "ja" || typeof word.dictForm !== "string" ||
            !word.dictForm.trim() || typeof word.secondary !== "string" ||
            !["KNOWN", "IGNORED", "UNKNOWN"].includes(word.knownStatus)) continue;
          added += insert.run(crypto.randomUUID(), word.dictForm.trim(), word.secondary, word.knownStatus).changes;
        }
        db.sql.exec("COMMIT");
        return added;
      } catch (error) {
        db.sql.exec("ROLLBACK");
        throw error;
      }
    },
    handle(request) {
      const route = routes.get(new URL(request.url).pathname);
      if (route && request.method === "POST") return route(db, request);
    },
  };
}

export function localStudy(server) {
  const store = library(":memory:", "migrations", true);
  server.httpServer?.once("close", store.close);
  server.middlewares.use(async (req,res,next) => {
    if (req.method !== "POST" || (!req.url.startsWith("/api/") && req.url !== "/logout")) return next();
    try {
      const response = await store.handle(new Request("http://localhost"+req.url,{
        method: "POST", headers: req.headers, body: req, duplex: "half",
      }));
      if (!response) return next();
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) { next(error); }
  });
}
