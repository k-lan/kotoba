import { test } from "node:test";
import assert from "node:assert/strict";
import { readNotes, mapNotes } from "../src/features/anki/parser.ts";

test("Anki headers, reordered fields, markup, media and quoted tabs", () => {
  const { names, rows } = readNotes(
    '#separator:tab\n#columns:EN\tJA\tAudio\n"one\ttwo"\t<b>話</b>\t[sound:a.mp3]',
  );
  assert.deepEqual(names, ["EN", "JA", "Audio"]);
  assert.deepEqual(mapNotes(rows, 1, 0), [
    { ja: "話", en: "one\ttwo", audio: "a.mp3" },
  ]);
});
test("rejects broken imports and invalid mappings", () => {
  assert.throws(() => readNotes("one"));
  assert.throws(() => readNotes("one\ttwo\nthree"));
  assert.throws(() => mapNotes([["一", "one"]], 0, 0));
  assert.throws(() => mapNotes([["", "one"]], 0, 1));
});
