import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { database } from "./database.mjs";
import { annotated } from "../src/features/flashcards/language.ts";

const analysis = {
  tokens: [
    ["通っ", "かよっ", "通う", "動詞", "連用形", "かよう"],
    ["た", "た", "た", "助動詞", "終止形", "た"],
  ],
  grammar: [],
  target: ["通う", "かよう", "", "", "", ""],
  patch: [0, ["通った", "かよう", "", "", "", "通う"]],
};
test("corrections leave the imported clips and annotations intact", () => {
  const raw = [["通った", "とおる", "a", "", "other.mp3", "通る"]];
  const corrected = annotated("通った", raw, analysis);
  assert.equal(corrected[0][1], "かよう");
  assert.equal(corrected[0][4], "");
  assert.equal(raw[0][4], "other.mp3");
  assert.equal(raw[0][1], "とおる");
  const tokens = annotated("通った", [["通っ", "かよう", "", "", "", "通う"], "た"], {
    ...analysis,
    patch: undefined,
  });
  assert.deepEqual(tokens[0].slice(6), ["動詞", "連用形", "かよっ"]);
});

test("reindexing a verified reading preserves the source, schedule, event and previous link", () => {
  const db = database();
  const run = (name) => db.sql.exec(readFileSync("migrations/" + name + ".sql", "utf8"));
  run("0001_study");
  run("0003_fsrs");
  run("0005_lookup");
  db.sql.exec(`INSERT INTO vocabulary VALUES('old','通う','とおる','KNOWN');
 INSERT INTO cards(id,sentence,target,created_ms) VALUES('s','通った','通う',1);
 INSERT INTO lookup_details VALUES('s','[[["通った","とおる","","","","通る"]],[["通う","とおる"]]]');
 INSERT INTO schedules VALUES('s','listening',3,10,'{}',0);
 INSERT INTO reviews VALUES(1,'r','s','listening',1,3,'{}');`);
  for (const m of ["0007_intelligence", "0008_evidence", "0009_language"]) run(m);
  db.sql
    .prepare("INSERT INTO language_analysis(context_id,analysis) VALUES('s',?)")
    .run(JSON.stringify(analysis));
  for (let n = 0; n < 2; n++) db.sql.exec(readFileSync("tools/index-analysis.sql", "utf8"));
  const get = (q) => db.sql.prepare(q).get();
  assert.equal(get("SELECT reading FROM original_occurrences WHERE position=-1").reading, "とおる");
  assert.equal(get("SELECT count(*) n FROM word_attempts").n, 1);
  assert.equal(
    get("SELECT reading FROM vocabulary v JOIN word_attempts a ON a.word_id=v.id").reading,
    "かよう",
  );
  assert.equal(get("SELECT revision FROM schedules").revision, 3);
  assert.equal(get("SELECT event_json FROM reviews").event_json, "{}");
  assert.equal(get("SELECT raw->>'$.targetReading' orig FROM contexts").orig, "とおる");
  db.sql.close();
});
