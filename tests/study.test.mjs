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
  const {preloadWords} = await import("../src/features/vocabulary/index.ts");
  const fetch = t.mock.method(globalThis,"fetch",async () => Response.json([{word:"猫",reading:"ネコ",status:"known"}]));
  fetch.mock.mockImplementationOnce(async () => new Response(null,{status:503}));
  await assert.rejects(preloadWords());
  const pending = preloadWords();
  assert.equal(preloadWords(),pending);
  assert.equal((await pending).index[0].fields[1],"ねこ");
  assert.equal(preloadWords(),pending);
  assert.equal(fetch.mock.callCount(),2);
});

test("preview and undo reuse media and keep the next grade on the restored revision", async t => {
  const {prepare} = await import("../src/features/study/index.ts");
  const requests = [];
  t.mock.method(globalThis,"fetch",async (path,options) => {
    requests.push([path,options.body]);
    if (path === "/api/rate") return Response.json({eventId:"a"});
    if (path === "/api/edit") return new Response(null,{status:409});
    return new Response("test",{headers:{"Content-Type":"audio/mpeg"}});
  });
  const note = {ja:"朝",audio:"test.mp3",image:"",target:"朝",definition:""};
  const first = await prepare({id:"a",revision:4,note,due:2,reviewed:1,intervals:[60000],
    upcoming:[{...note,id:"b",revision:0,ja:"夜",intervals:[60000]}]});
  const next = first.preview();
  assert.equal(next.id,"b");
  assert.equal(next.reviewed,2);
  assert.equal(next.due,1);
  const restored = first.restored();
  assert.equal(restored.media.get(note.audio),first.media.get(note.audio));
  assert.equal(requests.length,1);
  await restored.choices[0].submit(1500);
  assert.equal(JSON.parse(requests[1][1]).revision,6);
  const edit = restored.edit({...note,ja:"昼"});
  assert.equal(restored.note.ja,"昼");
  await assert.rejects(edit);
  assert.equal(restored.note.ja,"朝");
});
