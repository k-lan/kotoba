import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
test("D1 migration is repeatable and rejects orphan schedules", () => {
  const db = new DatabaseSync(":memory:");
  const sql = readFileSync("migrations/0001_study.sql", "utf8");
  db.exec(sql);
  db.exec(sql);
  assert.throws(() => db.exec("INSERT INTO schedules VALUES ('missing','reading',0,0,'{}')"), /FOREIGN KEY/);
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

test("unmarked definitions and edited sentences keep their visible text", async () => {
  const { cleanText, alignWords } = await import("../src/features/flashcards/definition.ts");
  assert.equal(cleanText("よむ[,よむ;k1] 【読[よ,よむ;k1]む】{ ★}\n\n{1. read}"), "よむ 【読む】 ★\n1. read");
  assert.equal(cleanText("本[ほん]です。\n\n[example]"),"本です。\n[example]");
  const book = ["本","ほん"];
  const tokens = [book,["です"],"。"];
  assert.deepEqual(alignWords("この本だ。",tokens),["この",book,"だ。"]);
});
