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
    "分かんない>分かる",
    "知らねえ>知る",
    "食べろ>食べる",
    "待ってろ>待つ",
    "やめろ>やめる",
    "早く>早い しろ>する よ",
    "何 してん>する の ？",
    "すげえ>すごい",
    "頑張って>頑張る ね",
    "会議 を 行った>行う",
    "ｶﾞﾝﾊﾞﾚ>ガンバレ ！",
    "見たい>見る とき も ある さ",
    "帰った>帰る あと で",
    "雨 なん>なに だろう>だ か",
    "話し方 は すごく>すごい 自然だ>自然",
    "私たち の クラス の",
    "ちょっと 待て>待つ",
    "食べ>食べる に 行って>行く",
    "どうして 分かった>分かる の",
    "ええっ ？",
    "楽しい じゃん",
    "赤ちゃん が いる",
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
  assert.ok(count.cuts < count.segmenterCuts / 10, JSON.stringify(count));
  assert.ok(count.found / count.verbs > 0.7, JSON.stringify(count));
});

test("ambiguous words and cuts are checked in context and uncertain answers keep the local words", async () => {
  const { createRefiner } = await import("../src/features/vocabulary/doubts.ts");
  const asked = [];
  const pick = wanted => async questions => {
    asked.push(...questions);
    return questions.map(({ options }) => {
      const i = options.findIndex(option => wanted.some(word => option.startsWith(word)));
      return i < 0 ? null : i;
    });
  };
  const base = async (texts) => Promise.all(texts.map(text => split(text)));
  const texts = ["小さな教会だった。", "そこで式を行った。", "三年間塾に通った。", "私は全く知らない。"];
  const lines = await createRefiner(base, pick(["行う", "通う"]))(texts, []);
  assert.match(show(lines[1]), /行った>行う/);
  assert.match(show(lines[2]), /通った>通う/);
  assert.deepEqual(lines.map(line => line.map(token => token.text).join("")), texts);
  const question = asked.find(({ target }) => target === "行った");
  assert.equal(question.kind, "word");
  assert.match(question.before, /^小さな教会だった。\nそこで/);
  assert.match(question.after, /三年間塾に通った。$/);
  assert.deepEqual(await createRefiner(base, async questions => questions.map(() => null))(texts, []), await base(texts));
  const [said] = await createRefiner(base, pick(["言う"]))(["なんていったの？"], []);
  assert.match(show(said), /いった>言う/);
  const cut = await createRefiner(base, pick(["は | まったく"]))(["専務はまったくの面食いです。"], []);
  assert.match(show(cut[0]), /は まったく/);
  await assert.rejects(createRefiner(base, async () => { throw new Error("offline"); })(texts, []));
});
