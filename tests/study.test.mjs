import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { queue, createItem, scheduler } from "../src/features/study/queue.ts";
import { mapWords, parse } from "../src/features/vocabulary/parse.ts";
import { profile } from "../tools/inspect.mjs";

const now = new Date(2026, 11, 19, 12);
const note = { ja: "一", audio: "", target: "", definition: "", image: "" };

test("due before new, local daily limit and rollover", () => {
  const items = Array.from({ length: 20 }, (_, i) => createItem(note, String(i), +now - 20 + i));
  assert.equal(queue(items, now).available, 15);
  for (const item of items.slice(0, 15)) {
    item.introduced = +now;
    item.schedule = scheduler.next(item.schedule, now, 3).card;
  }
  assert.equal(queue(items, now).first, undefined);
  const next = queue(items, now).wake;
  assert.ok(next > now);
  assert.equal(queue(items, next).due, 15);
  const tomorrow = queue(items, new Date(2026, 11, 20));
  assert.equal(tomorrow.available, 5);
  assert.equal(tomorrow.first.id, "0");
});

test("Migaku mapping keeps unknown columns and source values", () => {
  const raw = { word: "朝", reading: "あさ", status: 0, other: { count: 4 } };
  const { rows } = parse(JSON.stringify({ WordList: [raw] }));
  const [word] = mapWords(rows, "word", "reading", "status");
  assert.deepEqual(word.raw, raw);
  assert.equal(word.status, "0");
  assert.throws(() => mapWords(rows, "missing", "", ""));
  assert.throws(() => parse("[null]"));
});

test("legacy Anki profile separates book and media notes without emitting text", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE col(models); CREATE TABLE notes(id,mid,flds); CREATE TABLE cards(nid,ord); CREATE TABLE revlog(id);");
  db.prepare("INSERT INTO col VALUES (?)").run(JSON.stringify({ "1": {
    id: 1, name: "Study", flds: [{name:"Text"},{name:"Media"}], tmpls: [{name:"Review"}],
  }}));
  db.exec("INSERT INTO cards VALUES (1,0),(2,0)");
  const add = db.prepare("INSERT INTO notes VALUES (?,1,?)");
  add.run(1,"private text\x1f");
  add.run(2,"private text\x1f[sound:a.wav]<img src='a.png'>");
  const report = profile(db);
  assert.deepEqual(report.types[0].variants.map(v => v.kind), ["text only", "audio + image"]);
  assert.equal(report.types[0].primaryMedia.neither, 2);
  assert.ok(!JSON.stringify(report).includes("private text"));
  db.close();
});

test("D1 migration is repeatable and rejects orphan schedules", () => {
  const db = new DatabaseSync(":memory:");
  const sql = readFileSync("migrations/0001_study.sql", "utf8");
  db.exec(sql);
  db.exec(sql);
  assert.throws(() => db.exec("INSERT INTO schedules VALUES ('missing','reading',0,0,'{}')"), /FOREIGN KEY/);
  db.close();
});

test("source staging can resume and preserves source IDs and binary fields", async () => {
  const { stage, records } = await import("../tools/stage.mjs");
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("migrations/0002_sources.sql", "utf8"));
  db.exec("CREATE TABLE notes(id INTEGER, data BLOB); INSERT INTO notes VALUES(9007199254740993,x'0102')");
  const query = (sql, params) => db.prepare(sql).all(...params);
  for (let i = 0; i < 2; i++) await stage("anki", "abc", records(db), query);
  const row = db.prepare("SELECT * FROM source_rows").get();
  assert.equal(row.source_id, "9007199254740993");
  assert.equal(JSON.parse(row.payload).data.base64, "AQI=");
  assert.equal(db.prepare("SELECT row_count FROM source_manifests").get().row_count, 1);
  db.close();
});

test("Migaku homographs keep separate readings and independent tracking", () => {
  const rows = [
    { dictForm: "人気", secondary: "にんき", knownStatus: "KNOWN", tracked: 1 },
    { dictForm: "人気", secondary: "ひとけ", knownStatus: "UNKNOWN", tracked: 1 },
  ];
  const words = mapWords(rows, "dictForm", "secondary", "knownStatus");
  assert.deepEqual(words.map(w => w.reading), ["にんき", "ひとけ"]);
  assert.deepEqual(words.map(w => w.raw), rows);
});

test("inspection explains an unhydrated Git LFS pointer", async () => {
  const { inspect } = await import("../tools/inspect.mjs");
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "kotoba-test-"));
  try {
    const path = join(dir, "test.apkg");
    await writeFile(path, "version https://git-lfs.github.com/spec/v1\noid sha256:test\nsize 999\n");
    await assert.rejects(inspect(path), /git lfs pull/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rank due reviews by recall risk without pulling forward or unsuspending cards", () => {
  const make = (id, stability, overdue) => {
    const item = createItem(note, id, +now - 12 * 86400000);
    item.introduced = item.added;
    Object.assign(item.schedule, {
      state: 2, stability, difficulty: 5, reps: 3, last_review: new Date(item.added),
      due: new Date(+now - overdue * 86400000),
    });
    return item;
  };
  const strong = make("older", 40, 3);
  const weak = make("risk", 4, 1);
  const tomorrow = make("tomorrow", 1, -1);
  const paused = { ...make("paused", 1, 5), suspended: true };
  const never = { ...createItem(note, "never", +now), suspended: true };
  const before = +weak.schedule.due;
  const result = queue([strong, weak, tomorrow, paused, never], now);
  assert.equal(result.first.id, "risk");
  assert.equal(result.due, 2);
  assert.equal(result.available, 0);
  assert.equal(+result.wake, +tomorrow.schedule.due);
  assert.equal(+weak.schedule.due, before);
  const learning = make("learning", 10, 0);
  learning.schedule.state = 1;
  assert.equal(queue([strong, weak, learning], now).first.id, "learning");
});

test("project staged rows without overwriting subsequent study", async () => {
  const sql = await import("../tools/project.mjs");
  const db = new DatabaseSync(":memory:");
  for (const name of ["0001_study", "0002_sources", "0003_fsrs"])
    db.exec(readFileSync("migrations/" + name + ".sql", "utf8"));
  const put = db.prepare("INSERT INTO source_rows VALUES(?,?,?,?)");
  put.run("m", "WordList", "0", JSON.stringify({dictForm:"朝",secondary:"あさ",knownStatus:"KNOWN"}));
  put.run("a", "revlog", "1000", JSON.stringify({cid:"123", ease:"3"}));
  const input = JSON.stringify([{id:"anki:123", note, added:1, schedule:{reps:2}, dueMs:2000, suspended:true}]);
  for (let i=0; i<2; i++) {
    db.prepare(sql.words).run("m");
    db.prepare(sql.cards).run(input);
    db.prepare(sql.schedules).run(input);
    db.prepare(sql.reviews).run("a");
    if (!i) db.exec("UPDATE schedules SET due_ms=3000");
  }
  const row = db.prepare("SELECT * FROM schedules").get();
  assert.equal(row.due_ms, 3000);
  assert.equal(row.suspended, 1);
  assert.equal(row.skill, "reading");
  assert.equal(db.prepare("SELECT count(*) n FROM reviews").get().n, 1);
  assert.equal(db.prepare("SELECT term FROM vocabulary").get().term, "朝");
  db.close();
});

test("time only active review segments, discard idle gaps and cap long cards", async () => {
  const {reviewTimer} = await import("../src/features/flashcards/timer.ts");
  let time = 0;
  const timer = reviewTimer(() => time);
  timer.reset(true);
  time += 2400;
  timer.update(false);
  time += 15000;
  timer.update(true);
  time += 3600000;
  timer.update(true);
  time += 1100;
  assert.equal(timer.finish(),3500);
  timer.reset(true);
  time += 40000;
  timer.update(true);
  time += 35000;
  assert.equal(timer.finish(),60000);
});
