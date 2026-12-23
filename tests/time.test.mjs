import { test } from "node:test";
import assert from "node:assert/strict";
import { database } from "./database.mjs";
import { stats } from "../worker/study.ts";
import { ingest } from "../worker/intelligence.ts";
import { studyMeter, studyTime } from "../src/features/mining/time.ts";

function meter() {
  const clock = { time: 0 };
  const sent = [];
  const study = studyMeter((activity, ms) => sent.push([activity, ms]), () => clock.time);
  function run(activity, seconds) {
    for (let i = 0; i < seconds; i++) {
      study.tick(activity);
      clock.time += 1000;
    }
    study.tick(undefined);
  }
  return { ...study, clock, sent, run };
}

test("watching and mining are timed apart and saved about once a minute", () => {
  const { run, flush, touch, sent } = meter();
  run("watching", 90);
  assert.deepEqual(sent, [["watching", 60000]]);
  touch();
  run("mining", 10);
  run(undefined, 30);
  flush();
  assert.deepEqual(sent.slice(1), [["watching", 30000], ["mining", 10000]]);
});

test("a paused word left alone stops counting after a minute, playback does not", () => {
  const idle = meter();
  idle.run("mining", 600);
  idle.flush();
  assert.equal(idle.sent.reduce((total, [, ms]) => total + ms, 0), 60000);
  idle.touch();
  idle.run("mining", 20);
  idle.flush();
  assert.deepEqual(idle.sent.at(-1), ["mining", 20000]);
  const film = meter();
  film.run("watching", 600);
  film.flush();
  assert.equal(film.sent.reduce((total, [, ms]) => total + ms, 0), 600000);
});

test("sleep is left out and short scraps wait for the next save", () => {
  const { tick, flush, clock, sent } = meter();
  tick("watching");
  clock.time += 3600000;
  tick("watching");
  clock.time += 600;
  tick(undefined);
  flush();
  assert.deepEqual(sent, []);
  tick("watching");
  clock.time += 700;
  tick(undefined);
  flush();
  assert.deepEqual(sent, [["watching", 1300]]);
});

test("statistics add saved time to its day and cap broken rows", async t => {
  const db = database("0001_study", "0003_fsrs", "0005_lookup", "0007_intelligence");
  t.after(() => db.sql.close());
  const rows = [
    studyTime("watching", 60000, "youtube:abcdefghijk"),
    studyTime("watching", 9e9, "mine"),
    studyTime("mining", 15000, "mine"),
    { ...studyTime("mining", 15000, "mine"), at: Date.now() - 8 * 86400000 },
    { ...studyTime("watching", 0, "mine"), kind: "dictionaryTime", durationMs: 9e9 },
    { ...studyTime("watching", 0, "mine"), durationMs: -5 },
  ];
  const response = await ingest(db, new Request("https://example.org", { method: "POST", body: JSON.stringify(rows) }));
  assert.deepEqual(await response.json(), { inserted: 6 });
  const week = await (await stats(db)).json();
  assert.equal(week.length, 7);
  const { watching, mining, dictionary, elapsed, total } = week.at(-1);
  assert.deepEqual({ watching, mining, dictionary, elapsed, total }, { watching: 180000, mining: 15000, dictionary: 300000, elapsed: 0, total: 0 });
  assert.equal(week.slice(0, 6).reduce((sum, day) => sum + day.watching + day.mining, 0), 0);
});
