import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { accentDrops, moraOf } from "../src/contracts.ts";
import { nextQuestion, pairs } from "../src/features/pitch/pairs.ts";
import { pairClip as clipFile } from "../tools/pair-clips.mjs";
import { pairClip, pitchHistory, scores } from "../worker/pitch.ts";
import { ingest } from "../worker/intelligence.ts";
import { stats } from "../worker/study.ts";
import { database } from "./database.mjs";

const post = body => new Request("https://fluffest.com/api/events", { method: "POST", body: JSON.stringify(body) });
const answer = (clip, drop, correct, at = 1) => ({ clip, drop, correct, at });
const random = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

test("small kana share a beat and accent tags give the beat before the drop", () => {
  assert.deepEqual(moraOf("きょうしつ"), ["きょ", "う", "し", "つ"]);
  assert.deepEqual(moraOf("がっこー"), ["が", "っ", "こ", "ー"]);
  assert.deepEqual(accentDrops("たまご", "k2,h"), [2, 0]);
  assert.deepEqual(accentDrops("おとこ", "o"), [3]);
  assert.deepEqual(accentDrops("たまご", "k9"), []);
  assert.deepEqual(accentDrops("tamago", "h"), []);
});

test("every pair has two accents, a recording for each and no unused recordings", () => {
  const clips = pairs.flatMap(({ choices }) => choices.map(({ clip }) => clip));
  assert.equal(new Set(clips).size, clips.length);
  for (const { reading, choices: [flat, other] } of pairs) {
    assert.equal(flat.drop, 0);
    assert.ok(other.drop > 0 && other.drop < moraOf(reading).length, reading);
    for (const { word, meaning, clip } of [flat, other]) assert.ok(word && meaning && clipFile("/" + clip)?.length > 1000, clip);
  }
  const files = readdirSync("tools/pairs", { recursive: true }).filter(name => name.endsWith(".mp3")).map(name => "pairs/" + name);
  assert.deepEqual(files.toSorted(), clips.toSorted());
});

test("every pair matches the accents and words that were checked", () => {
  const checked = new Set(["tofugu", "kanjialive"].flatMap(name =>
    JSON.parse(readFileSync(`tools/pairs/${name}.json`, "utf8")).map(([word, reading, drop]) => [name, word, reading, drop].join())));
  for (const { reading, choices } of pairs) for (const { word, drop, clip } of choices)
    assert.ok(checked.has([clip.split("/")[1], word, reading, drop].join()), word);
});

test("the order never hints at the answer, and a pair rests before it returns", () => {
  const next = random(7);
  const asked = [];
  const readings = [];
  let flat = 0;
  for (let i = 0; i < 2000; i++) {
    const question = nextQuestion(pairs, [], new Set(), asked, next);
    assert.ok(!readings.slice(-6).includes(question.pair.reading));
    readings.push(question.pair.reading);
    if (question.asked.drop === 0) flat++;
    asked.push(question.asked.clip);
  }
  assert.ok(flat > 900 && flat < 1100, String(flat));
});

test("missed pairs return more often, and removed recordings take their pair with them", () => {
  const [missed, removed] = pairs;
  const clips = missed.choices.map(({ clip }) => clip);
  const history = pairs.flatMap(({ choices }, i) => choices.map(({ clip }) => ({ clip, correct: 1, at: 100 + i })));
  history.push({ clip: clips[0], correct: 0, at: 999 });
  const skipped = new Set([removed.choices[1].clip]);
  const next = random(11);
  const drawn = Array.from({ length: 1000 }, () => nextQuestion(pairs, history, skipped, [], next).pair);
  const count = drawn.filter(pair => pair === missed).length;
  assert.ok(count > 330 && count < 480, String(count));
  assert.ok(!drawn.includes(removed));
  assert.equal(nextQuestion([], [], new Set(), []), undefined);
  assert.equal(nextQuestion([missed], [], new Set(), clips).pair, missed);
});

test("scores use the last hundred answers", () => {
  const old = Array.from({ length: 30 }, (_, i) => answer("a", 0, 0, i));
  const latest = Array.from({ length: 100 }, (_, i) => answer("b", i % 2 ? 2 : 1, i % 4 ? 1 : 0, 100 + i));
  assert.deepEqual(scores([...old, ...latest]), [
    { shape: "first", total: 50, correct: 25 }, { shape: "middle", total: 50, correct: 50 },
  ]);
});

test("answers are kept, scored and timed, and removed recordings stop counting", async () => {
  const DB = database(...readdirSync("migrations").map(name => name.slice(0, -4)).filter(name => name !== "0004_host").sort());
  const history = async () => (await pitchHistory(DB)).json();
  assert.deepEqual(await history(), { today: 0, scores: [], last: [], skipped: [] });
  const at = Date.now();
  const event = (id, kind, data) => ({ id, session: "s", kind, at, level: "pair", ...data });
  const rows = [
    event("a", "pitch", { clip: "x-0", drop: 0, answer: 1, correct: false, durationMs: 90000 }),
    event("b", "pitch", { clip: "x-0", drop: 0, answer: 0, correct: true, durationMs: 1000, at: at + 1 }),
    event("c", "pitch", { clip: "x-1", drop: 1, answer: 0, correct: false, durationMs: 1000 }),
    event("d", "pitch", { clip: "old", drop: 1, level: "drop", correct: true }),
  ];
  for (let i = 0; i < 2; i++) await ingest(DB, post(rows));
  const first = await history();
  assert.deepEqual([first.today, first.scores], [3, [{ shape: "flat", total: 2, correct: 1 }, { shape: "first", total: 1, correct: 0 }]]);
  assert.deepEqual(first.last.toSorted((a, b) => a.clip.localeCompare(b.clip)), [{ clip: "x-0", correct: 1, at: at + 1 }, { clip: "x-1", correct: 0, at }]);
  assert.equal((await (await stats(DB)).json()).at(-1).pitch, 62000);
  await ingest(DB, post([event("e", "pitchSkip", { clip: "x-1" })]));
  const second = await history();
  assert.deepEqual([second.today, second.scores, second.skipped], [2, [{ shape: "flat", total: 2, correct: 1 }], ["x-1"]]);
  DB.sql.close();
});

test("recordings come from the app's own files and nothing else", async () => {
  const seen = [];
  const assets = { fetch: async url => (seen.push(url), new Response("sound")) };
  const read = name => pairClip(assets, name, "https://fluffest.com/api/media");
  const clip = await read("pairs/tofugu/ame-1.mp3");
  assert.deepEqual([clip.status, clip.headers.get("Content-Type"), await clip.text()], [200, "audio/mpeg", "sound"]);
  for (const name of ["pairs/../index.html", "pairs/tofugu/ame.mp3", "pairs/other/ame-1.mp3"]) assert.equal((await read(name)).status, 404);
  assert.deepEqual(seen, ["https://fluffest.com/pairs/tofugu/ame-1.mp3"]);
  assert.equal((await pairClip({ fetch: async () => new Response(null, { status: 404 }) }, "pairs/tofugu/none-1.mp3", "https://fluffest.com")).status, 404);
});
