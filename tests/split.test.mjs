import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadExamples } from "@johnmorrisdotca/jisho/examples";
import { splitter } from "./splitter.mjs";

const split = splitter();
const show = tokens => tokens.map(({ text, lemma }) => text + (lemma ? ">" + lemma : "")).join(" ");

test("hand-checked lines keep whole words and find their dictionary forms", async () => {
  for (const expected of [
    "もう 食べちゃった>食べる んだ けど 。",
    "閉じ込められていた>閉じ込める 。",
    "彼 に 言われた>言う 通り に やってみた>やる 。",
    "めっちゃ 面白かった>面白い よね",
    "ちゃんと 片付けておいて>片付ける 。",
    "田中 さん と 行かなきゃ>行く いけない",
    "会い>会う に 行った>行く 。",
    "見てらんない>見る",
    "分かんない>分かる",
    "知らねえ>知る",
    "食べろ>食べる",
    "待ってろ>待つ",
    "やめろ>やめる",
    "早く>早い しろ>する よ",
    "何 してん>する の ？",
    "すげえ>すごい",
    "なんて いった>いう の ？",
    "学校 に いった>いく",
    "会議 を 行った>行う",
    "ｶﾞﾝﾊﾞﾚ>ガンバレ ！",
  ]) {
    const text = expected.split(" ").map(part => part.split(">")[0]).join("");
    assert.equal(show(await split(text)), expected);
  }
});

test("splitting never changes the subtitle text", async () => {
  for (const text of ["え…３０分も\n待ったの？", "か\u3099んばった㈱ﾊﾟﾝ", "致し ます", "\u200b雨\ufeff", "👨‍👩‍👧と𠮷野家", "OK！ラーメン①", "　", ""])
    assert.equal((await split(text)).map(token => token.text).join(""), text);
});

test("example sentences stay close to Sudachi's words", async t => {
  const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
  const count = { sentences: 0, cuts: 0, segmenterCuts: 0, verbs: 0, found: 0 };
  for (const [id, ends, verbs] of JSON.parse(readFileSync("tests/split-reference.json", "utf8"))) {
    const text = (await loadExamples(id, { mode: "unfiltered" }))[0].japanese;
    assert.equal(ends.at(-1), text.length, "Regenerate the reference after updating the examples");
    const tokens = await split(text);
    const starts = new Map();
    let offset = 0;
    for (const token of tokens) {
      starts.set(offset, token.lemma ?? token.text);
      offset += token.text.length;
      if (!ends.includes(offset)) count.cuts++;
    }
    assert.equal(offset, text.length);
    for (const { index, segment } of segmenter.segment(text)) if (!ends.includes(index + segment.length)) count.segmenterCuts++;
    for (const [start, lemma] of verbs) {
      count.verbs++;
      if (starts.get(start) === lemma) count.found++;
    }
    count.sentences++;
  }
  t.diagnostic(JSON.stringify(count));
  assert.ok(count.cuts < count.segmenterCuts / 5, JSON.stringify(count));
  assert.ok(count.found / count.verbs > 0.7, JSON.stringify(count));
});
