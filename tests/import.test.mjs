import { test } from "node:test";
import assert from "node:assert/strict";
import { readNotes, mapNotes } from "../src/features/anki/parser.ts";

function importNotes(text) {
  const { rows, fields } = readNotes(text);
  return mapNotes(rows, fields);
}

test("sentence alone is enough, even with a blank translation", () => {
  const expected = [{ ja: "そうだね", target: "", definition: "", audio: "", image: "" }];
  assert.deepEqual(importNotes("そうだね"), expected);
  for (const value of ["", "unused"]) {
    assert.deepEqual(importNotes("#columns:Sentence\tTranslation\nそうだね\t" + value), expected);
  }
});

test("map named fields, preserve word gloss and choose sentence audio", () => {
  const fields = "Word Audio\tScreenshot\tSentence\tTarget Word\tDefinitions\tSentence Audio";
  const note = '[sound:w.mp3]\t<img src="a.webp">\t<b>話[はなし;h]</b> を 聞[き,きく;k2]く\t話[はなし;h]\t"話\t{story}"\t[sound:s.mp3]';
  assert.deepEqual(importNotes("#columns:" + fields + "\n" + note), [
    { ja: "話を聞く", target: "話", definition: "話\t{story}", image: "a.webp", audio: "s.mp3" },
  ]);
});

test("preserve sentence breaks, omit empty notes and ignore unrelated sounds", () => {
  const cards = importNotes("#columns:Sentence\tWord Audio\nあ[;a]<br>そう\t[sound:w.mp3]\n\tmissing");
  assert.equal(cards.length, 1);
  assert.equal(cards[0].ja, "あ\nそう");
  assert.equal(cards[0].audio, "");
});

test("reject inconsistent fields, missing sentences and duplicate mappings", () => {
  assert.throws(() => readNotes("one\ttwo\nthree"));
  assert.throws(() => importNotes("#columns:Translation\nunused"));
  assert.throws(() => importNotes("#columns:Sentence\tDefinitions\n\tword"));
  const { rows, fields } = readNotes("一\t二");
  assert.throws(() => mapNotes(rows, { ...fields, target: 0 }));
});

test("clean reading-only tags and keep punctuation from Migaku braces", () => {
  assert.equal(importNotes("朝[あさ]{ } 雨[あめ;a]{。}")[0].ja, "朝雨。");
});
