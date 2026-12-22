import { test } from "node:test";
import assert from "node:assert/strict";
import { studyFixture } from "../tools/dev/study.mjs";
import { origin } from "../worker/auth.ts";
import { miningLookup } from "../src/features/mining/dictionary.ts";
import { shards } from "../tools/dictionary.mjs";
import { definition, findWord, forms, pageFor, prefixes, readSentence, related, search } from "../src/features/vocabulary/lexicon.ts";

test("JMdict resolves English, romaji, folded kana, readings, inflections and contracted forms", async () => {
  for (const q of ["食べる", "たべる", "タベル", "taberu", "食べました", "食べちゃった", "食べなきゃ"]) {
    const { word } = (await search(q))[0];
    assert.equal(word.written, "食べる");
    assert.equal(word.reading, "たべる");
    assert.equal(word.common, true);
    assert.match(word.meaning, /eat/);
  }
  assert.equal((await search("rain"))[0].word.written, "雨");
  assert.deepEqual((await search("汚れる")).map((h) => h.word.reading).sort(), ["けがれる", "よごれる"]);
  assert.deepEqual(await search("  "), []);
  assert.deepEqual(await search("あ".repeat(101)), []);
  const { word, path } = (await search("飲んじゃった"))[0];
  assert.equal(word.written, "飲む");
  assert.deepEqual(path, ["te", "completed", "past"]);
  assert.equal(Object.fromEntries(forms(word))["飲んでしまう"], "飲んじゃう");
  assert.equal(Object.fromEntries(forms((await search("行く"))[0].word))["過去"], "行った");
  assert.equal(Object.fromEntries(forms((await search("勉強"))[0].word))["丁寧"], "勉強します");
});

test("tapped words open with their usual reading unless the card gives one", async (t) => {
  const pages = shards();
  t.mock.method(globalThis, "fetch", async (url) => new Response(pages[/dict\/(\d+)/.exec(url)[1]]));
  for (const [word, reading] of [["本", "ほん"], ["人", "ひと"], ["入る", "はいる"], ["頭", "あたま"]])
    assert.equal((await findWord(word)).reading, reading);
  assert.equal((await findWord("本", "もと")).reading, "もと");
  assert.equal((await findWord("食べちゃった")).written, "食べる");
  assert.equal(await findWord("夜が"), null);
  const parts = await readSentence("本を食べた。");
  assert.deepEqual(parts.map((part) => part.detail?.slice(0, 2)), [["本", ""], undefined, ["食べた", "たべる"], undefined]);
  assert.equal(parts[2].detail[5], "食べる");
});

test("Japanese sentences return clickable words and particles in order with the original inflected form", async () => {
  const sentence = await search("統計を見る");
  assert.deepEqual(sentence.map(({ word }) => [word.written, word.reading]), [
    ["統計", "とうけい"], ["を", "を"], ["見る", "みる"],
  ]);
  assert.match(sentence[1].word.meaning, /direct object/);
  const past = await search("統計を見た。");
  assert.deepEqual(past.map((h) => h.word.id), sentence.map((h) => h.word.id));
  assert.equal(past[2].surface, "見た");
  assert.deepEqual(past[2].path, ["past"]);
  assert.deepEqual((await search("私は寿司を食べました。")).map((h) => h.word.written), ["私", "は", "寿司", "を", "食べる"]);
});

test("separated terms, repeats and expressions retain distinct entries without fragmenting single words", async () => {
  const written = async (q) => (await search(q)).map((h) => h.word.written);
  assert.deepEqual(await written("猫　犬、猫 雨"), ["猫", "犬", "雨"]);
  assert.deepEqual(await written("魚を食べなきゃ"), ["魚", "を", "食べる"]);
  assert.deepEqual(await written("飲んじゃった 食べちゃった"), ["飲む", "食べる"]);
  assert.deepEqual(await written("雨が降る"), ["雨が降る", "雨", "が", "降る"]);
  assert.deepEqual(await written("けがれる"), ["汚れる"]);
  assert.deepEqual(await written("食べ"), []);
});

test("prefix matches include uncommon words and alternate spellings", () => {
  assert.equal(pageFor("ｱﾒ"), pageFor("あめ"));
  const data = [[1, "雨空", "あまぞら", ["雨空", "雨ぞら"], "", false, "rainy sky", 100000]];
  assert.equal(prefixes(data, "アマ")[0].word.written, "雨空");
  assert.equal(prefixes(data, "雨ぞ")[0].word.written, "雨ぞら");
  assert.deepEqual(prefixes(data, "朝"), []);
});

test("entry has detailed senses, linked words, bilingual credited examples and related kanji", async () => {
  const { word } = (await search("雨"))[0];
  const { entry, examples } = await definition(word.id);
  assert.ok(entry.senses.some((s) => s.seeAlso.length));
  assert.ok(examples.some((e) => e.english && e.credit.id && e.furigana.some((p) => p.reading === "あめ")));
  const links = await related(word);
  assert.ok(links.length);
  assert.ok(links.every((h) => h.word.reading && h.word.id !== word.id));
});

test("history distinguishes searches, visible rows, opens, lookups, time and homographs without grading or adding vocabulary", async (t) => {
  const app = studyFixture({ sample: true });
  t.after(() => app.close());
  const post = async (path, body) =>
    (
      await app.handle(
        new Request(origin + "/api/" + path, {
          method: "POST",
          headers: { origin },
          body: JSON.stringify(body),
        }),
      )
    ).json();
  const before = await post("today");
  const original = await post("words");
  const word = { lemma: "人気", reading: "にんき" };
  const rows = [
    { kind: "dictionarySearch", query: "人気" },
    { kind: "dictionarySearch", query: "人気" },
    { kind: "dictionarySearch", query: "no results" },
    { kind: "dictionaryView", ...word },
    { kind: "dictionaryView", lemma: "別", reading: "べつ" },
    { kind: "dictionaryOpen", ...word },
    { kind: "dictionaryOpen", ...word },
    { kind: "dictionaryOpen", ...word, reading: "ひとけ" },
    { kind: "dictionaryTime", ...word, durationMs: 900 },
    { kind: "dictionaryExample", ...word },
    { kind: "dictionaryOpen", lemma: "雨", reading: "あめ" },
    miningLookup("雨", { spelling: "雨", reading: "あめ", meaning: "rain" }, "mine"),
  ].map((r, i) => ({ ...r, id: String(i), session: "one", at: i + 1 }));
  assert.equal((await post("events", rows)).inserted, rows.length);
  assert.equal((await post("events", rows)).inserted, 0);
  const { queries, words } = await post("dictionary");
  assert.deepEqual(queries, [
    { query: "no results", total: 1, last: 3 },
    { query: "人気", total: 2, last: 2 },
  ]);
  assert.equal(words.length, 3);
  assert.deepEqual(words[2], { ...word, opens: 2, views: 1, lookups: 0, external: 0, duration: 900, last: 7 });
  assert.equal(words[1].reading, "ひとけ");
  assert.equal(words[0].lookups, 1);
  const { actions } = await post("profile", { id: "雨" });
  assert.ok(actions.some((a) => a.kind === "dictionaryOpen" && a.total === 1));
  assert.deepEqual(await post("words"), original);
  assert.deepEqual(await post("today"), before);
});
