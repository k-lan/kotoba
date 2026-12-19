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

test("vocabulary shares pending work and retries failed preloads", async t => {
  const {QueryClient} = await import("@tanstack/react-query");
  const {wordsQuery} = await import("../src/features/vocabulary/data.ts");
  const client = new QueryClient();
  const fetch = t.mock.method(globalThis,"fetch",async () => Response.json([{word:"猫",reading:"ネコ",status:"known"}]));
  fetch.mock.mockImplementationOnce(async () => new Response(null,{status:503}));
  await assert.rejects(client.fetchQuery(wordsQuery));
  const pending = client.prefetchQuery(wordsQuery);
  const data = await client.fetchQuery(wordsQuery);
  await pending;
  assert.equal(data.index[0].fields[1],"ねこ");
  assert.equal(await client.fetchQuery(wordsQuery),data);
  assert.equal(fetch.mock.callCount(),2);
  client.clear();
});

test("preview and undo reuse media and keep the next grade on the restored revision", async t => {
  const {QueryClient} = await import("@tanstack/react-query");
  const {preview,restored,mediaQuery} = await import("../src/features/study/index.ts");
  const client = new QueryClient();
  const requests = t.mock.method(globalThis,"fetch",async ()=>new Response("test",{headers:{"Content-Type":"audio/mpeg"}}));
  const note = {ja:"朝",audio:"test.mp3",image:"",target:"朝",definition:""};
  const first = {id:"a",revision:4,note,due:2,reviewed:1,intervals:[60000],
    upcoming:[{...note,id:"b",revision:0,ja:"夜",intervals:[60000]}]};
  const audio = await client.fetchQuery(mediaQuery(first.note.audio));
  const next = preview(first);
  assert.equal(next.id,"b");
  assert.equal(next.reviewed,2);
  assert.equal(next.due,1);
  assert.equal(restored(first).revision,6);
  assert.equal(await client.fetchQuery(mediaQuery(restored(first).note.audio)),audio);
  assert.equal(requests.mock.callCount(),1);
  assert.equal(first.revision,4);
  client.clear();
});
