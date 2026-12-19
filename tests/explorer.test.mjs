import { createEmptyCard, generatorParameters } from "ts-fsrs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { database } from "./database.mjs";
import { practice, profile, progress, sources, forms } from "../worker/explorer.ts";
import { ingest } from "../worker/intelligence.ts";
import { srt, timeline, recommendations, batches } from "../src/features/vocabulary/cues.ts";
import { encounters } from "../src/features/vocabulary/playback.ts";
import { summarize, applyProbe } from "../src/features/vocabulary/learning.ts";

const run = (db, name) => db.sql.exec(readFileSync("migrations/" + name + ".sql", "utf8"));
const post = (data) => new Request("https://example.org", { method: "POST", body: JSON.stringify(data) });
function setup() {
  const db = database();
  run(db, "0001_study");
  run(db, "0003_fsrs");
  run(db, "0005_lookup");
  db.sql.exec(`INSERT INTO vocabulary VALUES ('cat','猫','ねこ','KNOWN'),('dog','犬','いぬ','KNOWN');
 INSERT INTO cards(id,sentence,target,audio_key,created_ms) VALUES ('a','猫がいる','猫[ねこ]','a.mp3',1),('b','白い猫です','白い','b.mp3',1),('c','猫もいます','犬{,}猫','c.mp3',1),('d','白い猫がいる','白い','a.mp3',1);
 INSERT INTO lookup_details VALUES ('a','[[["猫","ねこ"]],[["猫","ねこ"]]]'),('b','[["白い",["猫","ネコ"],"です"],[["白い","しろい"]]]'),('c','[[["猫","ねこ"]],[["犬","いぬ"],",",["猫","ねこ"]]]'),('d','[[["猫","ねこ"]],[]]');
 INSERT INTO reviews VALUES (1,'x','a','listening',1,1,'{"time":1000}'),(2,'y','c','listening',2,3,'{}');`);
  run(db, "0007_intelligence");
  run(db, "0008_evidence");
  run(db, "0008_evidence");
  return db;
}
test("single, shared and kana targets preserve rating attribution and exclude familiar clips", async () => {
  const db = setup();
  const clips = await (await practice(db, post({ ids: ["cat"] }))).json();
  assert.deepEqual(
    clips.map((c) => c.id),
    ["b"],
  );
  const entry = async () => (await profile(db, post({ id: "cat" }))).json();
  assert.equal((await entry()).history.length, 1);
  assert.equal((await entry()).skills[0].duration, 1000);
  db.sql.exec(
    `INSERT INTO reviews VALUES(3,'z','a','listening',3,3,'{"elapsedMs":2000,"evidence":{"flipMs":1200,"hintMs":200,"promptReplays":1,"lookups":0}}')`,
  );
  const data = await (await progress(db)).json();
  assert.equal(data.reviews[0].latency, 1200);
  assert.equal(data.reviews[0].assisted, 1);
  db.sql.exec("UPDATE reviews SET event_json=json_set(event_json,'$.undone','yes') WHERE seq=3");
  assert.deepEqual(
    (await entry()).history.map((r) => r.rating),
    [1],
  );
  assert.equal(db.sql.prepare("SELECT count(*) n FROM reviews").get().n, 3);
  db.sql.close();
});

test("subtitle round trip preserves attribution, raw cues and separate exposure events", async () => {
  const db = setup();
  const rows = srt("1\r\n00:00:01,250 --> 00:00:04,000\r\n（田中(たなか)）\r\n猫といえば山猫だ。\r\n");
  const words = [{ word: "猫", id: "cat", reading: "ねこ", status: "KNOWN" }];
  const lines = await timeline(rows, words, await (await forms(db)).json());
  const [line] = lines;
  assert.equal(line.startMs, 1250);
  assert.equal(line.speaker, "田中");
  assert.deepEqual(line.patterns, ["といえば"]);
  assert.ok(line.raw.includes("たなか"));
  assert.equal(recommendations(lines, words, summarize({ reviews: [], probes: [], habits: [] })).length, 1);
  assert.equal(batches(Array(51).fill(line)).length, 2);
  assert.equal(batches(Array(3).fill({ text: "猫".repeat(10000) })).length, 2);
  for (const expected of [1, 0])
    assert.equal((await (await ingest(db, post(lines))).json()).inserted, expected);
  const entries = async () => (await sources(db, post({ source: line.source }))).json();
  assert.equal((await entries())[0].seen, 0);
  await ingest(db, post([{ id: "e", session: "q", kind: "exposure", context: line.id, at: 1000 }]));
  assert.equal((await entries())[0].seen, 1);
  assert.equal((await entries())[0].endMs, 4000);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM reviews").get().n, 2);
  db.sql.close();
});

test("seek, pauses and partial plays never count as a full encounter", () => {
  const cycle = encounters([{ id: "c", startMs: 0, endMs: 1000 }]);
  cycle.tick(0, 1);
  cycle.tick(300, 1);
  cycle.pause();
  assert.deepEqual(cycle.tick(950, 1), []);
  cycle.reset();
  cycle.tick(0, 1);
  assert.equal(cycle.tick(690, 1).length, 0);
  assert.equal(cycle.tick(710, 1).length, 1);
  assert.equal(cycle.tick(990, 1).length, 0);
  cycle.reset();
  cycle.tick(0, 1);
  assert.equal(cycle.tick(800, 1).length, 1);
});

test("transfer difficulties flag apparently stable words without changing grades", () => {
  const prior = summarize({
    reviews: [{ id: "x", total: 6, recent: 5, misses: 0, hard: 0, assisted: 0, lapses: 1 }],
    probes: [],
    habits: [],
  });
  const revised = applyProbe(applyProbe(prior, "x", false), "x", true);
  assert.equal(prior.category("x"), "安定");
  assert.equal(revised.category("x"), "要確認");
  assert.equal(revised.map.get("x").total, 6);
});

test("forecasts use the active schedule and leave its revision untouched", async () => {
  const db = setup();
  const now = new Date();
  const card = { ...createEmptyCard(now), state: 2, stability: 5, difficulty: 4, last_review: now };
  db.sql
    .prepare("INSERT INTO fsrs_models VALUES ('local','FSRS-6',?,'{}')")
    .run(JSON.stringify(generatorParameters().w));
  db.sql.prepare("INSERT INTO schedules VALUES('a','listening',4,?,?,0)").run(+now, JSON.stringify(card));
  const view = await (await profile(db, post({ id: "cat" }))).json();
  assert.equal(view.forecast.length, 1);
  assert.equal(view.forecast[0].recall, 100);
  assert.equal(db.sql.prepare("select revision from schedules").get().revision, 4);
  db.sql.close();
});

test("speaker cues protect names in dialogue and suppress fragment recommendations", async () => {
  const rows = await timeline(
    [
      { start: 0, end: 2, text: "（山田太郎(やまだたろう)）こんにちは" },
      { start: 2, end: 3, text: "（太郎）うん\n（田中）太郎と山田さん" },
    ],
    [
      { word: "山", reading: "やま", id: "a", status: "KNOWN" },
      { word: "太郎", reading: "たろう", id: "b", status: "KNOWN" },
    ],
    [],
  );
  assert.equal(rows[1].speaker, "太郎・田中");
  assert.equal(rows[1].sentence, "うん太郎と山田さん");
  assert.ok(rows[1].tokens.includes("太郎"));
  assert.ok(rows[1].tokens.includes("山田"));
  const suggestions = recommendations(
    [{ ...rows[0], tokens: [["閉"], "じ込める"] }],
    [],
    summarize({ reviews: [], probes: [], habits: [] }),
  );
  assert.equal(suggestions[0].score, 0);
});
