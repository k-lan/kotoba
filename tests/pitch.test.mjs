import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { accentDrops, moraOf } from "../src/contracts.ts";
import { chooseWords, heardWords, pitchRound, recordingKey, scores } from "../worker/pitch.ts";
import { ingest } from "../worker/intelligence.ts";
import { stats } from "../worker/study.ts";
import { database } from "./database.mjs";

const recording = (word, reading, accent, clip = word + ".mp3") => ({ word, reading, accent, clip, meaning: "a · b" });
const word = (reading, drop) => ({ word: reading, reading, meaning: "", clip: reading + ".mp3", drop });
const answer = ({ word, reading, drop }, correct, at = 1, level = "drop") => ({ word, reading, drop, correct, at, level });
const post = body => new Request("https://fluffest.com/api/pitch", { method: "POST", body: JSON.stringify(body) });

test("small kana share a beat and accent tags give the beat before the drop", () => {
  assert.deepEqual(moraOf("きょうしつ"), ["きょ", "う", "し", "つ"]);
  assert.deepEqual(moraOf("がっこー"), ["が", "っ", "こ", "ー"]);
  assert.deepEqual(accentDrops("たまご", "k2,h"), [2, 0]);
  assert.deepEqual(accentDrops("おとこ", "o"), [3]);
  assert.deepEqual(accentDrops("たまご", "k9"), []);
  assert.deepEqual(accentDrops("tamago", "h"), []);
});

test("only recordings with one audible answer become questions", () => {
  const words = heardWords([
    recording("魚", "さかな", "h"), recording("男", "おとこ", "o"), recording("端", "はし", "h,o"),
    recording("電車", "でんしゃ", "h,a"), recording("木", "き", "a"), recording("何", "", "a"),
    recording("参考になる", "さんこうになる", "h"), recording("キリがない", "きりがない", "h"), recording("転がる", "ころがる", "h"),
    recording("薬", "やく", "a", "shared.mp3"), recording("役", "やく", "o", "shared.mp3"),
  ]);
  assert.deepEqual(words.map(({ word, drop, meaning }) => [word, drop, meaning]), [["魚", 0, "a"], ["男", 0, "a"], ["端", 0, "a"], ["転がる", 0, "a"]]);
});

test("a round balances the answers and brings back missed words", () => {
  const flat = ["さかな", "くるま", "つくえ", "からだ", "こども", "とけい"].map(reading => word(reading, 0));
  const early = ["いのち", "めがね", "みどり"].map(reading => word(reading, 1));
  const late = ["たまご", "こころ", "おかし"].map(reading => word(reading, 2));
  const words = [...flat, ...early, ...late];
  const drops = chooseWords(words, [], "drop", 8).map(({ drop }) => drop);
  assert.equal(drops.filter(drop => !drop).length, 4);
  const places = chooseWords(words, [], "place", 9).map(({ drop }) => drop);
  for (const drop of [0, 1, 2]) assert.equal(places.filter(value => value === drop).length, 3);
  const history = [...flat.map((item, i) => answer(item, 1, i + 1)), answer(flat[3], 0, 50), answer(flat[4], 0, 51), answer(flat[4], 1, 52)];
  for (let i = 0; i < 20; i++) {
    const chosen = chooseWords(words, history, "drop", 4).filter(({ drop }) => !drop).map(({ word }) => word);
    assert.deepEqual(chosen.toSorted(), ["からだ", "さかな"].toSorted());
  }
  assert.equal(new Set(chooseWords(words, history, "drop", 50).map(({ word }) => word)).size, words.length);
});

test("the place level leaves out words with only two beats", () => {
  assert.deepEqual(chooseWords([word("みず", 0), word("さかな", 0)], [], "place").map(({ word }) => word), ["さかな"]);
});

test("scores use the last hundred answers at that level", () => {
  const old = Array.from({ length: 30 }, (_, i) => answer(word("さかな", 0), 0, i));
  const latest = Array.from({ length: 100 }, (_, i) => answer(word("たまご", i % 2 ? 2 : 1), i % 4 ? 1 : 0, 100 + i));
  assert.deepEqual(scores([...old, ...latest, answer(word("さかな", 0), 1, 999, "place")], "drop"), [
    { shape: "first", total: 50, correct: 25 }, { shape: "middle", total: 50, correct: 50 },
  ]);
});

test("a round reads the deck's own recordings, saved answers and skipped clips", async () => {
  const DB = database(...readdirSync("migrations").map(name => name.slice(0, -4)).filter(name => name !== "0004_host").sort());
  const token = (term, reading, accent, clip, base = "") => [term, reading, accent, "gloss · other", clip, base];
  DB.sql.prepare("INSERT INTO lookup_details VALUES('card',?)").run(JSON.stringify([
    [token("魚", "さかな", "h", "fish.mp3"), "が", ["の", "の"], token("食べた", "たべる", "k2", "eat.mp3", "食べる")],
    [token("魚", "さかな", "h", "fish.mp3"), token("車", "くるま", "h", "missing.mp3")],
    [token("机", "つくえ", "h", "unchecked.mp3"), token("朝", "あさ", "a", "changed.mp3")],
  ]));
  DB.sql.prepare("INSERT INTO lookup_details VALUES('word',?)").run(JSON.stringify(["魚", "さかな", "h", "", "", ""]));
  for (const name of ["fish.mp3", "eat.mp3", "unchecked.mp3", "changed.mp3"]) DB.sql.prepare("INSERT INTO media(name,pack,start,bytes) VALUES(?,'pack',0,1)").run(name);
  const checked = new Set(await Promise.all([["fish.mp3", 0], ["eat.mp3", 2], ["changed.mp3", 0]].map(([clip, drop]) => recordingKey({ clip, drop }))));
  const round = async () => (await pitchRound(DB, post({ level: "drop" }), checked)).json();
  assert.deepEqual((await (await pitchRound(DB, post({ level: "drop" }))).json()).words, []);
  const first = await round();
  assert.deepEqual(first.words.map(({ word, clip, drop }) => [word, clip, drop]).toSorted(), [["食べる", "eat.mp3", 2], ["魚", "fish.mp3", 0]].toSorted());
  assert.deepEqual([first.today, first.scores], [0, []]);
  const event = (id, kind, data) => ({ id, session: "s", kind, at: Date.now(), ...data });
  const answered = event("a", "pitch", { word: "食べる", reading: "たべる", clip: "eat.mp3", drop: 2, level: "drop", answer: 0, correct: false, durationMs: 90000 });
  for (let i = 0; i < 2; i++) await ingest(DB, post([answered]));
  const second = await round();
  assert.deepEqual([second.today, second.scores], [1, [{ shape: "middle", total: 1, correct: 0 }]]);
  assert.equal((await (await stats(DB)).json()).at(-1).pitch, 60000);
  await ingest(DB, post([event("b", "pitchSkip", { clip: "eat.mp3" })]));
  const third = await round();
  assert.deepEqual(third.words.map(({ word }) => word), ["魚"]);
  assert.deepEqual([third.today, third.scores], [0, []]);
  assert.equal((await pitchRound(DB, post({ level: "other" }))).status, 400);
  DB.sql.close();
});
