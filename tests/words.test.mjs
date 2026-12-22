import { test } from "node:test";
import assert from "node:assert/strict";
import { arrange } from "../src/contracts.ts";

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
