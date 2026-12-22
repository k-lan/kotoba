import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { database } from "./database.mjs";
import { ingest, insight } from "../worker/intelligence.ts";

const post = (data) => new Request("https://example.org", { method: "POST", body: JSON.stringify(data) });
const migration = (name) => readFileSync("migrations/" + name + ".sql", "utf8");

function setup() {
  const db = database();
  const sql = db.sql;
  sql.exec(migration("0001_study") + migration("0003_fsrs") + migration("0005_lookup"));
  sql.exec(`INSERT INTO vocabulary VALUES ('a','雨','あめ',''),('b','人気','にんき',''),('c','人気','ひとけ','');
    INSERT INTO cards(id,sentence,target,created_ms) VALUES ('1','雨です','雨',0),('2','人気がない','人気',0);
    INSERT INTO lookup_details VALUES ('1','[[["雨","あめ"],"です"],[["雨","あめ"]]]');
    INSERT INTO reviews(event_id,card_id,skill,reviewed_ms,rating,event_json) VALUES ('r','1','reading',1,3,'{}'),('u','1','reading',2,1,'{"undone":"x"}');`);
  sql.exec(migration("0007_intelligence") + migration("0007_intelligence"));
  return db;
}

test("versioned contexts keep history through edits and exclude undo and ambiguous readings", async () => {
  const db = setup();
  db.sql.exec(`UPDATE cards SET target='人気',sentence='人気の店' WHERE id='1';
    INSERT INTO reviews(event_id,card_id,skill,reviewed_ms,rating,event_json) VALUES ('s','1','reading',3,1,'{}');`);
  const view = await (await insight(db, post({ term: "雨", reading: "あめ" }))).json();
  assert.deepEqual(view, { examples: [], history: [{ skill: "reading", passed: 1, total: 1 }] });
  assert.equal(db.sql.prepare("SELECT count(*) n FROM word_reviews").get().n, 1);
  db.sql.close();
});

test("ingestion preserves raw data, retries safely, separates reading variants and never grades", async () => {
  const db = setup();
  const context = {
    kind: "context",
    id: "s1",
    source: "episode",
    sentence: "人気がない",
    tokens: [["人気", "ひとけ"], "がない"],
    original: "<i>人気</i>",
    startMs: 250,
  };
  const rows = [context, { id: "e", session: "p", kind: "lookup", at: 123 }];
  for (const inserted of [2, 0]) assert.deepEqual(await (await ingest(db, post(rows))).json(), { inserted });
  assert.equal((await ingest(db, post([{ ...context, id: "s2" }, {}]))).status, 400);
  assert.deepEqual(
    JSON.parse(db.sql.prepare("SELECT raw FROM contexts WHERE source='episode'").get().raw),
    context,
  );
  const examples = async (reading) =>
    (await (await insight(db, post({ term: "人気", reading }))).json()).examples;
  assert.deepEqual(await examples("ひとけ"), [{ sentence: "人気がない" }]);
  assert.deepEqual(await examples("にんき"), []);
  assert.deepEqual(await examples(""), []);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM reviews").get().n, 2);
  db.sql.close();
});
