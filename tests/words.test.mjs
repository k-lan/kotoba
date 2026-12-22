import { test } from "node:test";
import assert from "node:assert/strict";
import { arrange, overlay } from "../src/contracts.ts";
import { readSentence } from "../src/features/vocabulary/queries.ts";
import { findWord } from "../src/features/vocabulary/lexicon.ts";
import { createSplitter } from "../src/features/vocabulary/split.ts";
import { shards } from "../tools/dictionary.mjs";

const pages = shards();
const split = createSplitter(JSON.parse(pages.verbs).stems);

test("readings stay on their kanji when words are split", () => {
  const furigana = [{ text: "朝" , reading: "あさ" }, { text: "に" }, { text: "食", reading: "た" }, { text: "べる" }];
  const pieces = [{ text: "朝", detail: ["朝", "ちょう"] }, { text: "に" }, { text: "食べる", detail: ["食べる", "たべる"] }];
  assert.deepEqual(arrange("朝に食べる", pieces, furigana), [
    { detail: ["朝", "あさ"], parts: [{ text: "朝", reading: "あさ" }] },
    { detail: undefined, parts: [{ text: "に" }] },
    { detail: ["食べる", "たべる"], parts: [{ text: "食", reading: "た" }, { text: "べる" }] },
  ]);
});

test("a reading that covers two words joins them", () => {
  const pieces = [{ text: "日本", detail: ["日本", "にほん"] }, { text: "語", detail: ["語", "ご"] }, { text: "。" }];
  assert.deepEqual(arrange("日本語。", pieces, [{ text: "日本語", reading: "にほんご" }, { text: "。" }]), [
    { detail: ["日本語", "にほんご"], parts: [{ text: "日本語", reading: "にほんご" }] },
    { detail: undefined, parts: [{ text: "。" }] },
  ]);
});

test("text shows whole before it is split or when the split does not match", () => {
  const plain = [{ detail: undefined, parts: [{ text: "雨が降る" }] }];
  assert.deepEqual(arrange("雨が降る", undefined, [{ text: "雨が降る" }]), plain);
  assert.deepEqual(arrange("雨が降る", [{ text: "雨" }], [{ text: "雨が降る" }]), plain);
});

test("words around a card's known word are read with the whole sentence", async () => {
  const known = [{ text: "朝", detail: ["朝", "あさ", "k1"] }, { text: "になった。" }];
  assert.deepEqual(overlay(await readSentence("朝になった。", split), known), [
    known[0],
    { text: "に", detail: undefined },
    { text: "なった", detail: ["なった", "", "", "", "", "なる"] },
    { text: "。", detail: undefined },
  ]);
  assert.deepEqual(overlay([], known), known);
  assert.deepEqual(overlay([{ text: "朝に", detail: ["朝に", ""] }, { text: "なった。" }], known), [known[0], { text: "に" }, { text: "なった。" }]);
});

test("every kanji can be opened and tapped words mean what the sentence means", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => new Response(pages[/dict\/(\d+)/.exec(url)[1]]));
  const text = "昨日、新しい本を買いました。\nto become 大人になる\n駅の付近に店が多い。遠慮しないで食べてください。";
  const pieces = await readSentence(text, split);
  assert.equal(pieces.map((piece) => piece.text).join(""), text);
  for (const piece of pieces) if (/\p{Script=Han}/u.test(piece.text)) assert.ok(piece.detail, piece.text);
  const opened = {};
  for (const { text, detail } of pieces) if (detail) opened[text] = await findWord(detail[5] || text);
  for (const [word, reading, meaning] of [["本", "ほん", /book/], ["買いました", "かう", /buy/], ["付近", "ふきん", /vicinity/], ["店", "みせ", /shop/]]) {
    assert.equal(opened[word]?.reading, reading, word);
    assert.match(opened[word].meaning, meaning);
  }
  for (const [word, meaning] of [["なる", /become/], ["から", /from/], ["ここ", /here/], ["いつ", /when/], ["ない", /not/], ["こと", /thing/], ["みる", /see/], ["くる", /come/]])
    assert.match((await findWord(word)).meaning, meaning, word);
});
