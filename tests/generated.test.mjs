import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createEmptyCard, fsrs } from "ts-fsrs";
import { api } from "../src/contracts.ts";
import { madeMessage } from "../src/features/study/card.ts";
import { memoryD1 } from "../tools/dev/d1.mjs";
import { addModel } from "./database.mjs";
import { dayStart } from "../worker/daily.ts";
import { deleted } from "../worker/deleted.ts";
import { generated, make, refill } from "../worker/generated.ts";
import { kana } from "../src/contracts.ts";
import { check } from "../worker/sentence.ts";
import { create } from "../worker/create.ts";
import { insight } from "../worker/intelligence.ts";
import { rate, today, undo } from "../worker/study.ts";

const set = (...words) => new Set(words.map(kana));
const known = set("毎日", "公園", "友達", "行く", "見る", "食べる", "今", "とても", "楽しい", "人", "多い");
const unknown = set("開催", "推進", "今朝", "向上");
const parts = text => text.split(" ").map(part => { const [surface, base] = part.split("/"); return { text: surface, base: base ?? surface }; });
const written = (ja, words) => ({ situations: ["at a park"], ja, words: parts(words), speaker: "man", delivery: "surprised" });
const verdict = (ja, words, target = ["祭り"]) => check(written(ja, words), target, known, unknown);

test("a sentence passes only when the target is its one unknown word", () => {
  assert.deepEqual(verdict("公園の祭りはとても楽しかったです。", "公園 の 祭り は とても 楽しかった/楽しい です"), { ok: true });
  assert.deepEqual(verdict("友達と祭りに行って食べた。", "友達 と 祭り に 行って/行く 食べた/食べる"), { ok: true });
  for (const [ja, words] of [
    ["公園で祭りを開催した。", "公園 で 祭り を 開催 し/する た"],
    ["今朝は祭りに行った。", "今朝/今 は 祭り に 行った/行く"],
    ["公園で祭りを見るのは楽しい。", "公園 で 祭り を 見る は 楽しい"],
    ["公園はとても楽しいです。", "公園 は とても 楽しい です"],
    ["祭りの祭りは楽しいです。", "祭り の 祭り は 楽しい です"],
    ["祭りで校長を見たんです。", "祭り で 校長 を 見た/見る ん です"],
    ["祭りでＡＢを見たんです。", "祭り で ＡＢ を 見た/見る ん です"],
    ["祭りでとんかつを食べた。", "祭り で とんかつ/する を 食べた/食べる"],
  ]) assert.equal(verdict(ja, words).ok, false, ja);
  assert.deepEqual(verdict("公園で祭りを開催した。", "公園 で 祭り を 開催 し/する た").words, ["開催"]);
});

const words = Array.from({ length: 60 }, (_, i) => {
  const word = "語" + String.fromCharCode(0x3042 + i) + "物";
  return [word, "ご" + i, "meaning " + i, []];
});

function setup(t, list = words) {
  const DB = memoryD1();
  t.after(() => DB.sql.close());
  for (const file of readdirSync("migrations").filter(name => name.endsWith(".sql")).sort())
    DB.sql.exec(readFileSync("migrations/" + file, "utf8"));
  addModel(DB);
  for (const word of ["公園", "見る"]) DB.sql.prepare("INSERT INTO vocabulary VALUES(?,?,'','KNOWN')").run(word, word);
  const packs = new Map();
  const env = {
    DB,
    ANTHROPIC_KEY: { get: async () => "synthetic" }, GEMINI_KEY: { get: async () => "synthetic" },
    MEDIA: { put: async (key, bytes) => { packs.set(key, bytes); }, delete: async key => { packs.delete(key); }, get: async () => null },
    ASSETS: { fetch: async () => Response.json({ words: list }) },
  };
  const calls = { claude: [], similar: [], speech: [] };
  const behavior = { sentence: word => written("公園で" + word + "を見た。", "公園 で " + word + " を 見た/見る"), speech: 200, pairs: [] };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (String(url).includes("gemini-3.8-flash-tts")) {
      calls.speech.push(JSON.parse(options.body));
      return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: btoa("audio") } }] } }] }, { status: behavior.speech });
    }
    assert.match(String(url), /^https:\/\/api\.anthropic\.com\//);
    const body = JSON.parse(options.body);
    const input = JSON.parse(body.messages.at(-1).content[0].text);
    if (input.fresh) calls.similar.push(input);
    else calls.claude.push(input);
    return Response.json({
      id: "m", type: "message", role: "assistant", model: "fake", stop_reason: "end_turn", stop_sequence: null,
      content: [{ type: "text", text: JSON.stringify(input.fresh ? { pairs: behavior.pairs } : behavior.sentence(input.word, input)) }],
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  });
  const act = async body => {
    const response = await generated(env, new Request("https://example.org" + api.generated, { method: "POST", body: JSON.stringify(body) }));
    return response.headers.get("Content-Type")?.includes("json") ? response.json() : response.status;
  };
  const queue = async () => (await today(DB)).json();
  const one = (sql, ...args) => Object.values(DB.sql.prepare(sql).get(...args))[0];
  const mined = (id, state = {}, target = "") => {
    const now = new Date(Date.now() - 1000);
    DB.sql.prepare("INSERT INTO cards(id,sentence,target,created_ms) VALUES(?,?,?,0)").run(id, "例文" + id, target);
    DB.sql.prepare("INSERT INTO schedules VALUES(?,'reading',0,?,?,0)").run(id, +now, JSON.stringify({ ...createEmptyCard(now), ...state }));
  };
  return { DB, env, packs, calls, behavior, act, queue, one, mined };
}
const review = { state: 2, stability: 1, difficulty: 5, reps: 1, last_review: new Date(Date.now() - 86400000) };

test("nothing is made or shown until the switch is on, and off hides everything without losing progress", async t => {
  const { DB, env, act, queue, calls } = setup(t);
  await refill(env);
  assert.equal(calls.claude.length, 0);
  assert.deepEqual(await act({ action: "make" }), { made: 5, failed: 0 });
  const { on, ready } = await act({ action: "state" });
  assert.deepEqual([on, ready.length], [false, 5]);
  assert.equal((await queue()).due, 0);
  await act({ action: "switch", on: true });
  const first = await queue();
  assert.equal(first.due, 5);
  assert.equal((await rate(DB, { json: () => ({ id: first.id, revision: 0, rating: 3 }) })).status, 200);
  const saved = DB.sql.prepare("SELECT * FROM schedules ORDER BY card_id").all();
  await act({ action: "switch", on: false });
  assert.equal((await queue()).due, 0);
  assert.equal((await (await today(DB)).json()).due, 0);
  assert.equal((await rate(DB, { json: () => ({ id: first.upcoming[0].id, revision: 0, rating: 3 }) })).status, 409);
  assert.deepEqual(DB.sql.prepare("SELECT * FROM schedules ORDER BY card_id").all(), saved);
  await act({ action: "switch", on: true });
  assert.equal((await queue()).due, 4);
});

test("cards explain only the unknown word, and older ones lose their sentence translation", async t => {
  const { DB, env, act, one } = setup(t, [["語", "ご", "word", []], ["カード", "カード", "card", []], ["祭り", "まつり", "festival", []]]);
  await make(env);
  const definitions = async () => Object.fromEntries((await act({ action: "state" })).ready.map(card => [card.target, card.definition]));
  const expected = { 語: "ご\nword", カード: "card", 祭り: "まつり\nfestival" };
  assert.deepEqual(await definitions(), expected);
  DB.sql.exec(`UPDATE cards SET definition=definition||char(10)||char(10)||'A translation.';
    UPDATE contexts SET raw=json_set(raw,'$.definition',(SELECT definition FROM cards WHERE id=contexts.id)) WHERE source='generated';
    UPDATE cards SET definition='mine'||char(10)||char(10)||'note' WHERE target='祭り'`);
  const migration = readFileSync("migrations/0014_generated_translation.sql", "utf8");
  DB.sql.exec(migration);
  assert.deepEqual(await definitions(), { ...expected, 祭り: "mine\n\nnote" });
  const versions = one("SELECT count(*) FROM contexts");
  DB.sql.exec(migration);
  assert.equal(one("SELECT count(*) FROM contexts"), versions);
});

test("the hourly run fills fifty cards in five runs, then does nothing", async t => {
  const { env, calls, act, one, packs } = setup(t);
  await act({ action: "switch", on: true });
  await refill(env);
  assert.equal(calls.speech.length, 10);
  for (let i = 0; i < 4; i++) await refill(env);
  assert.equal(calls.speech.length, 50);
  await refill(env);
  assert.equal(calls.speech.length, 50);
  assert.equal(packs.size, 50);
  assert.equal(one("SELECT count(*) FROM media WHERE name LIKE 'gen-%.wav'"), 50);
  assert.equal(one("SELECT count(DISTINCT target) FROM cards"), 50);
  assert.equal(one("SELECT count(*) FROM contexts WHERE source='generated' AND raw->>'$.voice' IS NOT NULL"), 50);
});

test("mined cards come first and new cards fill 45 minutes a day", async t => {
  const { DB, env, act, queue, mined, one } = setup(t);
  for (let i = 0; i < 4; i++) await make(env);
  const shown = () => one("SELECT count(*) FROM schedules WHERE card_id GLOB 'gen-*' AND suspended=0");
  const nextDay = () => DB.sql.exec("UPDATE observations SET at_ms=at_ms-86400000 WHERE id='generatedLimit'");
  for (let i = 0; i < 4; i++) mined("mine-" + i);
  await act({ action: "switch", on: true });
  assert.equal((await queue()).due, 30);
  assert.equal(shown(), 26);
  for (let i = 0; i < 100; i++) mined("old-" + i, review);
  assert.equal((await queue()).due, 130);
  nextDay();
  assert.equal((await queue()).due, 122);
  assert.equal(shown(), 18);
  for (let i = 100; i < 160; i++) mined("old-" + i, review);
  nextDay();
  assert.equal((await queue()).due, 164);
  assert.equal(shown(), 0);
});

test("new cards are set once a day, even when more are written or reviews drop out", async t => {
  const { DB, env, act, queue, mined, one } = setup(t);
  await make(env);
  for (let i = 0; i < 100; i++) mined("old-" + i, review);
  await act({ action: "switch", on: true });
  let current = await queue();
  assert.equal(current.due, 110);
  const shown = () => one("SELECT count(*) FROM schedules WHERE card_id GLOB 'gen-*' AND suspended=0 AND revision=0");
  for (let i = 0; i < 3; i++) await refill(env);
  DB.sql.exec("UPDATE schedules SET suspended=1 WHERE card_id GLOB 'old-*' AND card_id>'old-2'");
  current = await queue();
  assert.equal(shown(), 10);
  while (shown() > 4) {
    const { next } = await (await rate(DB, { json: () => ({ id: current.id, revision: current.revision, rating: 4 }) })).json();
    current = next;
  }
  await refill(env);
  await queue();
  assert.equal(shown(), 4);
  DB.sql.exec("UPDATE observations SET at_ms=at_ms-86400000 WHERE id='generatedLimit'");
  DB.sql.exec("UPDATE reviews SET reviewed_ms=reviewed_ms-86400000");
  await queue();
  assert.equal(shown(), 30);
});

test("the day's number of new cards follows real review times and holds while grading", async t => {
  const { env, act, queue, mined, DB } = setup(t);
  for (let i = 0; i < 4; i++) await make(env);
  const add = DB.sql.prepare("INSERT INTO reviews(event_id,card_id,skill,reviewed_ms,rating,event_json) VALUES(?,?,'reading',?,3,?)");
  const before = dayStart(Date.now()) - 86400000;
  for (let i = 0; i < 100; i++) {
    mined("old-" + i, review);
    add.run("r" + i, "old-" + i, before, JSON.stringify({ elapsedMs: 20000, before: { state: 2 } }));
  }
  for (let i = 0; i < 20; i++) {
    mined("gone-" + i, review);
    for (const state of [0, 1]) add.run("n" + i + state, "gone-" + i, before, JSON.stringify({ elapsedMs: 25000, before: { state } }));
  }
  DB.sql.exec("UPDATE schedules SET suspended=1 WHERE card_id GLOB 'gone-*'");
  await act({ action: "switch", on: true });
  let current = await queue();
  assert.equal(current.due, 114);
  for (let i = 1; i <= 8; i++) {
    const { next } = await (await rate(DB, { json: () => ({ id: current.id, revision: current.revision, rating: 4, elapsedMs: 5000 }) })).json();
    current = next;
    assert.equal(current.due, 114 - i);
  }
});

test("new cards are spread through reviews and the order holds while grading", async t => {
  const { DB, env, act, queue, mined } = setup(t);
  await make(env, 5);
  for (let i = 0; i < 19; i++) mined("old-" + i, { ...review, stability: i + 1 });
  await act({ action: "switch", on: true });
  let current = await queue();
  const order = [current, ...current.upcoming].map(card => card.id);
  assert.deepEqual(order.flatMap((id, i) => id.startsWith("gen-") ? [i] : []), [3, 7, 11, 15, 19]);
  for (let i = 0; i < 6; i++) {
    const { next } = await (await rate(DB, { json: () => ({ id: current.id, revision: current.revision, rating: 4 }) })).json();
    current = next;
    assert.deepEqual([current, ...current.upcoming].map(card => card.id), order.slice(i + 1));
  }
});

test("a remembered card comes back at an 85% chance of recall", async t => {
  const { DB, queue, mined } = setup(t);
  mined("old", { ...review, stability: 50, last_review: new Date(Date.now() - 50 * 86400000) });
  const { id, revision } = await queue();
  await rate(DB, { json: () => ({ id, revision, rating: 3 }) });
  const row = DB.sql.prepare("SELECT due_ms,state_json FROM schedules WHERE card_id='old'").get();
  const recall = fsrs({ w: JSON.parse(DB.sql.prepare("SELECT weights FROM fsrs_models").get().weights) })
    .get_retrievability({ ...JSON.parse(row.state_json), due: new Date(row.due_ms) }, new Date(row.due_ms), false);
  assert.ok(Math.abs(recall - 0.85) < 0.005, String(recall));
});

test("spoken words come first, and similar words start a week apart", async t => {
  const { DB, env, behavior, act, queue, calls } = setup(t);
  await make(env);
  const [first, second, third] = words.map(([word]) => word);
  behavior.pairs = [{ word: second, other: first }, { word: first, other: "知らない" }];
  const last = words[59][0];
  const move = (to, from) => DB.sql.prepare("UPDATE cards SET target=? WHERE target=?").run(to, from);
  move(last, words[9][0]);
  move("古い", words[8][0]);
  await make(env, 0);
  assert.deepEqual(calls.similar.at(-1).fresh.map(({ word }) => word).sort(), [last, "古い"].sort());
  await act({ action: "switch", on: true });
  const seen = () => DB.sql.prepare("SELECT c.target FROM cards c JOIN schedules s ON s.card_id=c.id WHERE s.suspended=0 ORDER BY s.due_ms").all().map(row => row.target);
  await queue();
  assert.deepEqual(seen(), [first, third, ...words.slice(3, 8).map(([word]) => word), last, "古い"]);
  let current = await queue();
  while (current.id !== DB.sql.prepare("SELECT id FROM cards WHERE target=?").get(first).id)
    current = (await (await rate(DB, { json: () => ({ id: current.id, revision: current.revision, rating: 4 }) })).json()).next;
  await rate(DB, { json: () => ({ id: current.id, revision: current.revision, rating: 4 }) });
  await queue();
  assert.equal(seen().includes(second), false);
  DB.sql.exec("UPDATE reviews SET reviewed_ms=reviewed_ms-8*86400000");
  await queue();
  assert.equal(seen().includes(second), true);
});

test("the stored list replaces the built one, and words that build on known kanji come sooner", async t => {
  const { DB, env, behavior, calls, queue, act } = setup(t);
  const list = [
    ["公園", "こうえん", "park", [], ["公こう", "園えん"]],
    ["複雑", "ふくざつ", "complex", [], ["複ふく", "雑ざつ"]],
    ["園長", "えんちょう", "head of a kindergarten", [], ["園えん", "長ちょう"]],
    ["用いる", "もちいる", "to use", [], ["用もち"], 1],
    ["校長", "こうちょう", "head teacher", [], ["校こう", "長ちょう"]],
  ];
  env.MEDIA.get = async key => key === "lists/words.json" ? Response.json({ words: list }) : null;
  behavior.sentence = word => written("公園で" + word + "を見た。", "公園 で " + word + " を 見た/見る");
  await make(env, 3);
  assert.deepEqual(calls.claude.map(({ word, style }) => [word, style]), [["園長", "spoken"], ["複雑", "spoken"], ["用いる", "written"]]);
  await act({ action: "switch", on: true });
  const { id, note, upcoming } = await queue();
  const shown = Object.fromEntries([{ id, ...note }, ...upcoming].map(card => [card.target, card.written]));
  assert.deepEqual(shown, { 園長: 0, 複雑: 0, 用いる: 1 });
});

test("words made from a known word and a common ending aren't taught", async t => {
  const entries = ["絶対に", "今まで", "どこか", "お花", "年寄り", "のどか"].map(word => [word, "", word, []]);
  const { DB, env, calls } = setup(t, entries);
  for (const word of ["絶対", "今", "どこ", "花", "お年寄り", "のど"]) DB.sql.prepare("INSERT INTO vocabulary VALUES(?,?,'','KNOWN')").run(word, word);
  await make(env);
  assert.deepEqual([...new Set(calls.claude.map(({ word }) => word))], ["のどか"]);
});

test("a similar card already shown but not studied is put back", async t => {
  const { DB, env, behavior, act, queue } = setup(t);
  await make(env, 2);
  await act({ action: "switch", on: true });
  const current = await queue();
  await rate(DB, { json: () => ({ id: current.id, revision: current.revision, rating: 4 }) });
  behavior.pairs = [{ word: words[0][0], other: words[1][0] }];
  DB.sql.exec("DELETE FROM observations WHERE id='generatedOrder'");
  await make(env, 0);
  assert.equal(DB.sql.prepare("SELECT s.suspended FROM schedules s JOIN cards c ON c.id=s.card_id WHERE c.target=?").get(words[1][0]).suspended, 1);
  await queue();
  assert.equal(DB.sql.prepare("SELECT s.suspended FROM schedules s JOIN cards c ON c.id=s.card_id WHERE c.target=?").get(words[1][0]).suspended, 1);
});

test("a card that comes back is ranked ahead of new cards", async t => {
  const { queue, mined } = setup(t);
  mined("new");
  mined("again", { state: 1, reps: 1, last_review: new Date(Date.now() - 61000) });
  mined("seen", review);
  const current = await queue();
  assert.deepEqual([current, ...current.upcoming].map(card => card.id), ["again", "new", "seen"]);
});

test("known and reject remove one card, bring in another, and undo exactly", async t => {
  const { DB, env, act, queue, one } = setup(t);
  for (let i = 0; i < 4; i++) await make(env);
  await act({ action: "switch", on: true });
  for (const action of ["known", "reject"]) {
    const before = await queue();
    const row = DB.sql.prepare("SELECT * FROM schedules WHERE card_id=?").get(before.id);
    const { eventId } = await act({ action, id: before.id });
    const after = await queue();
    assert.equal(after.due, 30);
    assert.equal(after.reviewed, 0);
    assert.equal(after.id, before.upcoming[0].id);
    assert.equal(one("SELECT count(*) FROM word_marks WHERE status='KNOWN'"), action === "known" ? 1 : 0);
    assert.equal(await act({ action: "restore", eventId }), 204);
    assert.deepEqual(DB.sql.prepare("SELECT * FROM schedules WHERE card_id=?").get(before.id), row);
    assert.equal(one("SELECT count(*) FROM word_marks"), 0);
    assert.deepEqual((await queue()).id, before.id);
    assert.equal(await act({ action: "restore", eventId }), 409);
  }
  assert.equal(one("SELECT count(*) FROM reviews"), 0);
});

test("a graded card can still be marked known, and undoing that keeps its progress", async t => {
  const { DB, env, act, queue, one } = setup(t);
  await make(env, 1);
  await act({ action: "switch", on: true });
  const { id } = await queue();
  const schedule = () => DB.sql.prepare("SELECT * FROM schedules WHERE card_id=?").get(id);
  const grade = async rating => (await rate(DB, { json: () => ({ id, revision: schedule().revision, rating }) })).json();
  const known = async () => {
    const before = schedule();
    const { eventId } = await act({ action: "known", id });
    assert.equal(schedule().suspended, 1);
    assert.equal(one("SELECT count(*) FROM word_marks WHERE status='KNOWN'"), 1);
    assert.equal(await act({ action: "restore", eventId }), 204);
    assert.deepEqual(schedule(), before);
    assert.equal(one("SELECT count(*) FROM word_marks"), 0);
  };
  const unseen = async () => {
    DB.sql.exec("UPDATE schedules SET due_ms=0");
    return (await queue()).note.unseen;
  };
  assert.equal(await unseen(), 1);
  const { eventId } = await grade(3);
  assert.equal(await unseen(), 0);
  assert.equal((await undo(DB, { json: () => ({ eventId }) })).status, 204);
  assert.equal(await unseen(), 1);
  await known();
  await grade(1);
  await known();
  assert.equal(one("SELECT count(*) FROM reviews"), 2);
  assert.equal(await unseen(), 0);
});

test("the hourly run rewrites unreviewed cards from an older prompt and leaves reviewed ones alone", async t => {
  t.mock.method(console, "log", () => {});
  const { DB, env, calls, behavior, act, one, packs } = setup(t, words.slice(0, 3));
  await make(env);
  await act({ action: "switch", on: true });
  DB.sql.exec("UPDATE contexts SET raw=json_remove(raw,'$.edition')");
  const [reviewed, bad, stale] = words.slice(0, 3).map(([word]) => DB.sql.prepare("SELECT id,target,sentence,audio_key audio FROM cards WHERE target=?").get(word));
  DB.sql.prepare("UPDATE schedules SET revision=1 WHERE card_id=?").run(reviewed.id);
  const now = ({ id }) => ({ ...DB.sql.prepare("SELECT id,target,sentence,audio_key audio FROM cards WHERE id=?").get(id) });
  calls.claude.length = 0;
  behavior.sentence = word => word === bad.target ? written("公園を見た。", "公園 を 見た/見る") : written("公園の" + word + "を見る。", "公園 の " + word + " を 見る");
  await refill(env);
  assert.deepEqual(now(reviewed), { ...reviewed });
  assert.deepEqual(now(bad), { ...bad });
  assert.equal(now(stale).sentence, "公園の" + stale.target + "を見る。");
  assert.notEqual(now(stale).audio, stale.audio);
  assert.ok(packs.has("v1/" + one("SELECT pack FROM media WHERE name=?", now(stale).audio)));
  assert.equal(one("SELECT revision FROM schedules WHERE card_id=?", stale.id), 0);
  assert.equal(one("SELECT sentence FROM contexts WHERE id=?", stale.id), stale.sentence);
  assert.equal(calls.claude.find(({ word }) => word === stale.target).meaning, words[2][2]);
  const asked = calls.claude.length;
  await refill(env);
  assert.equal(calls.claude.length, asked);
});

test("a rewrite that will be studied sooner goes before a new card", async t => {
  t.mock.method(console, "log", () => {});
  const { DB, env, calls, act } = setup(t);
  await make(env, 5);
  DB.sql.exec("UPDATE contexts SET raw=json_remove(raw,'$.edition')");
  await act({ action: "switch", on: true });
  calls.claude.length = 0;
  await refill(env);
  assert.deepEqual(new Set(calls.claude.map(({ word }) => word)), new Set(words.slice(0, 10).map(([word]) => word)));
});

test("rewriting stops at the day's recordings", async t => {
  t.mock.method(console, "log", () => {});
  const { DB, env, calls, act } = setup(t);
  await make(env, 5);
  await act({ action: "switch", on: true });
  DB.sql.exec("UPDATE contexts SET raw=json_remove(raw,'$.edition')");
  for (let i = 0; i < 90; i++) DB.sql.prepare("INSERT INTO contexts(id,source,card_id,sentence,raw) SELECT ?,'edit',card_id,sentence,'{}' FROM contexts WHERE source='generated' LIMIT 1").run("x" + i);
  const before = DB.sql.prepare("SELECT id,sentence FROM cards ORDER BY id LIMIT 5").all();
  await refill(env);
  for (const { id, sentence } of before) assert.equal(DB.sql.prepare("SELECT count(*) n FROM contexts WHERE card_id=? AND source='edit' AND id NOT GLOB 'x*'").get(id).n, 0, sentence);
  assert.ok(calls.claude.length);
});

test("sentences are offered studied words, least reused first", async t => {
  const { DB, env, calls, behavior } = setup(t, words.slice(0, 6));
  for (const [word, stability, revision] of [["花", 9, 1], ["牛", 2, 1], ["坂", 5, 0], ["墓", 1, 1]]) {
    if (word !== "墓") DB.sql.prepare("INSERT INTO vocabulary VALUES(?,?,'','KNOWN')").run(word, word);
    DB.sql.prepare("INSERT INTO cards(id,sentence,target,created_ms) VALUES(?,?,?,0)").run(word, word, word);
    DB.sql.prepare("INSERT INTO schedules(card_id,skill,revision,due_ms,state_json) VALUES(?,'reading',?,0,?)").run(word, revision, JSON.stringify({ stability }));
  }
  await make(env, 1);
  assert.deepEqual(calls.claude[0].learned, ["牛", "花"]);
  behavior.sentence = word => written("牛が" + word + "を見た。", "牛 が " + word + " を 見た/見る");
  await make(env, 1);
  behavior.sentence = word => written("公園で" + word + "を見た。", "公園 で " + word + " を 見た/見る");
  await make(env, 1);
  assert.deepEqual(calls.claude[2].learned, ["花", "牛"]);
});

test("a rejected word gets one different sentence, and a second rejection ends it", async t => {
  const { env, act, calls, one } = setup(t, words.slice(0, 1));
  const [word] = words[0];
  for (let i = 0; i < 2; i++) {
    await make(env);
    const { ready } = await act({ action: "state" });
    assert.equal(ready.length, 1);
    assert.equal(calls.claude.at(-1).previous.length, i);
    await act({ action: "reject", id: ready[0].id });
  }
  await make(env);
  assert.equal(calls.claude.length, 2);
  assert.equal(one("SELECT count(*) FROM cards WHERE target=?", word), 2);
});

test("unused and rejected sentences never appear as examples, and mining the same word still works", async t => {
  const { DB, env, act, queue } = setup(t);
  await make(env, 5);
  const [word] = words[0];
  const example = async () => (await (await insight(DB, { json: async () => ({ term: "公園", reading: "" }) })).json()).examples;
  DB.sql.exec(`INSERT INTO occurrences(context_id,position,surface,lemma,reading) SELECT id,0,'公園','公園','' FROM contexts WHERE source='generated'`);
  assert.deepEqual(await example(), []);
  await act({ action: "switch", on: true });
  const { id } = await queue();
  assert.equal((await example()).length, 5);
  await act({ action: "reject", id });
  assert.equal((await example()).length, 4);
  await act({ action: "switch", on: false });
  assert.deepEqual(await example(), []);
  await act({ action: "switch", on: true });
  const body = new FormData();
  body.set("ja", "採集した例文");
  body.set("target", words[1][0]);
  body.set("checkTarget", "1");
  const request = new Request("https://example.org/api/create", { method: "POST", body });
  request.headers.set("Content-Length", (await request.clone().arrayBuffer()).byteLength);
  const assets = { fetch: async () => Response.json({ entries: [[1, words[1][0], "ご", [words[1][0]]]] }) };
  assert.equal((await (await create(DB, env.MEDIA, request, assets)).json()).added, true);
  const cards = await queue();
  const ids = [cards, ...cards.upcoming].map(card => card.id);
  assert.equal(ids.filter(id => id.startsWith("mine-")).length, 1);
  assert.equal(ids.some(id => DB.sql.prepare("SELECT 1 FROM cards WHERE id=? AND target=? AND id GLOB 'gen-*'").get(id, words[1][0])), false);
  assert.ok(word);
});

test("each hourly run logs what it did", async t => {
  const lines = [];
  for (const level of ["log", "error"]) t.mock.method(console, level, line => lines.push(line));
  const { env, behavior, act } = setup(t);
  const run = async () => { lines.length = 0; await refill(env); return [...lines]; };
  assert.deepEqual(await run(), ["Hourly cards: switched off"]);
  await act({ action: "switch", on: true });
  const { sentence } = behavior;
  const skipped = words[3][0];
  behavior.sentence = word => word === skipped ? written("公園を見た。", "公園 を 見た/見る") : sentence(word);
  assert.deepEqual(await run(), [`No generated card for ${skipped}: length or characters`, "Hourly cards: 9 made, 1 failed, 9 of 50 waiting"]);
  for (let i = 0; i < 4; i++) await run();
  assert.deepEqual(await run(), ["Hourly cards: 1 made, 0 failed, 50 of 50 waiting"]);
  assert.deepEqual(await run(), ["Hourly cards: 0 made, 0 failed, 50 of 50 waiting"]);
  env.DB.sql.exec("UPDATE schedules SET revision=1");
  env.GEMINI_KEY = undefined;
  lines.length = 0;
  await assert.rejects(refill(env));
  assert.equal(lines.at(-1), "Hourly cards stopped: Provider keys are not configured");
});

test("bad sentences are retried with the problem word, then skipped for the day", async t => {
  const { env, calls, behavior, one, packs } = setup(t, [["の", "の", "particle", []], words[0]]);
  behavior.sentence = word => written("校長が" + word + "を見た。", "校長 が " + word + " を 見た/見る");
  assert.deepEqual(await make(env), { made: 0, failed: 1 });
  assert.deepEqual(calls.claude.map(call => call.avoid), [[], ["校長"], ["校長"], ["校長"], ["校長"]]);
  await make(env);
  assert.equal(calls.claude.length, 5);
  assert.equal(calls.speech.length + packs.size + one("SELECT count(*) FROM cards"), 0);
  assert.equal(one("SELECT count(*) FROM observations WHERE kind='generatedFinished'"), 0);
});

test("a provider outage stops the run and leaves nothing half made", async t => {
  const log = t.mock.method(console, "error", () => {});
  const { env, behavior, calls, one, packs, act } = setup(t);
  behavior.speech = 429;
  const { made } = await make(env);
  assert.equal(made, 0);
  assert.ok(calls.speech.length <= 7);
  assert.equal(packs.size + one("SELECT count(*) FROM cards") + one("SELECT count(*) FROM observations"), 0);
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map(call => call.arguments)), /synthetic/);
  env.GEMINI_KEY = undefined;
  assert.equal(await act({ action: "make" }), 503);
});

test("making cards says when they failed, not that there are none", async t => {
  const { act, behavior } = setup(t, words.slice(0, 15));
  const press = async () => madeMessage(await act({ action: "make" }));
  const failure = "カードを作成できませんでした。もう一度お試しください。";
  behavior.speech = 500;
  assert.equal(await press(), failure);
  behavior.speech = 200;
  const { sentence } = behavior;
  behavior.sentence = () => { throw new Error("Claude is down"); };
  assert.equal(await press(), failure);
  behavior.sentence = () => written("公園を見た。", "公園 を 見た/見る");
  assert.equal(await press(), failure);
  behavior.sentence = (word, input) => word === words[5][0] ? written("公園を見た。", "公園 を 見た/見る") : sentence(word, input);
  assert.equal(await press(), "4枚作成しました。1枚は作成できませんでした。");
  behavior.sentence = sentence;
  assert.equal(await press(), "5枚作成しました。");
  assert.equal(await press(), "新しいカードはありません。");
});

test("the celebration waits for the last new card and shows once", async t => {
  const { DB, env, act, queue } = setup(t, words.slice(0, 1));
  await act({ action: "switch", on: true });
  await refill(env);
  const card = await queue();
  await refill(env);
  assert.equal((await queue()).celebrate, undefined);
  const { eventId } = await (await rate(DB, { json: () => ({ id: card.id, revision: 0, rating: 4 }) })).json();
  assert.equal((await queue()).celebrate, true);
  assert.equal((await undo(DB, { json: () => ({ eventId }) })).status, 204);
  assert.equal(await act({ action: "celebrated" }), 204);
  assert.equal((await queue()).celebrate, undefined);
});

test("a generated card problem never blocks ordinary reviews", async t => {
  const log = t.mock.method(console, "error", () => {});
  const { DB, env, act, queue, mined } = setup(t);
  await make(env, 5);
  mined("mine-1");
  DB.sql.exec("UPDATE contexts SET raw=json_remove(raw,'$.targetReading') WHERE source='generated'");
  await act({ action: "switch", on: true });
  assert.equal((await queue()).due, 6);
  DB.sql.exec("CREATE TRIGGER broken BEFORE UPDATE ON schedules BEGIN SELECT raise(ABORT,'broken'); END");
  DB.sql.exec("DROP TABLE vocabulary_choices");
  assert.equal((await queue()).id, "mine-1");
  assert.equal((await (await today(DB)).json()).due, 6);
  assert.equal(log.mock.callCount(), 2);
});

test("the study day starts at four in the morning in Japan", () => {
  assert.equal(new Date(dayStart(Date.parse("2026-12-22T18:59:00Z"))).toISOString(), "2026-12-21T19:00:00.000Z");
  assert.equal(new Date(dayStart(Date.parse("2026-12-22T19:00:00Z"))).toISOString(), "2026-12-22T19:00:00.000Z");
});

test("deleting any card hides it, stops new cards for its word, and restores exactly", async t => {
  const { DB, env, act, queue, one, mined, calls } = setup(t, words.slice(0, 3));
  const change = body => deleted(DB, new Request("https://example.org" + api.deleted, { method: "POST", body: JSON.stringify(body) }));
  const schedules = () => DB.sql.prepare("SELECT * FROM schedules ORDER BY card_id").all();
  const [hard, spare] = [words[0][0], words[1][0]];
  mined("mine-hard", review, hard);
  await make(env);
  assert.deepEqual(calls.claude.map(call => call.word), [spare, words[2][0]]);
  await act({ action: "switch", on: true });
  assert.equal((await queue()).due, 3);
  const before = schedules();
  const generatedId = one("SELECT id FROM cards WHERE target=? AND id GLOB 'gen-*'", spare);
  const events = [];
  for (const id of ["mine-hard", generatedId]) {
    const response = await change({ action: "delete", id });
    assert.equal(response.status, 200);
    events.push((await response.json()).eventId);
    assert.equal((await change({ action: "delete", id })).status, 409);
  }
  assert.equal((await queue()).due, 1);
  await make(env);
  assert.equal(calls.claude.length, 2);
  assert.equal(one("SELECT count(*) FROM cards"), 3);
  assert.deepEqual((await (await change({ action: "list" })).json()).map(card => card.target), [spare, hard]);
  for (const eventId of events) assert.equal((await change({ action: "restore", eventId })).status, 204);
  assert.deepEqual(schedules(), before);
  assert.equal((await queue()).due, 3);
  assert.equal((await change({ action: "restore", eventId: events[0] })).status, 409);
  assert.deepEqual(await (await change({ action: "list" })).json(), []);
});

test("a waiting generated card stays hidden while its word's mined card is deleted", async t => {
  const { DB, env, act, queue, one, mined } = setup(t, words.slice(0, 1));
  const change = body => deleted(DB, new Request("https://example.org" + api.deleted, { method: "POST", body: JSON.stringify(body) }));
  await make(env);
  mined("mine-same", review, words[0][0]);
  await act({ action: "switch", on: true });
  assert.equal((await queue()).id, "mine-same");
  await change({ action: "delete", id: "mine-same" });
  assert.equal((await queue()).due, 0);
  assert.equal(one("SELECT suspended FROM schedules WHERE card_id GLOB 'gen-*'"), 1);
});

test("deleting a card can mark its word unknown, and restoring brings the word's state back", async t => {
  const { DB, mined, queue } = setup(t, words.slice(0, 1));
  const change = body => deleted(DB, new Request("https://example.org" + api.deleted, { method: "POST", body: JSON.stringify(body) }));
  const marks = () => DB.sql.prepare("SELECT v.term,m.status,m.after_seq FROM word_marks m JOIN vocabulary v ON v.id=m.word_id ORDER BY v.term").all().map(row => ({ ...row }));
  mined("mine-a", review, "公園");
  mined("mine-b", review, "難語");
  mined("mine-c", review, "");
  DB.sql.exec("INSERT INTO word_marks VALUES('公園','DECK',0)");
  const before = marks();
  const remove = async (id, unknown) => (await (await change({ action: "delete", id, unknown })).json()).eventId;
  const plain = await remove("mine-a", false);
  assert.deepEqual(marks(), before);
  await change({ action: "restore", eventId: plain });
  const events = [await remove("mine-a", true), await remove("mine-b", true), await remove("mine-c", true)];
  assert.equal((await change({ action: "delete", id: "mine-a", unknown: true })).status, 409);
  assert.deepEqual(marks().map(({ term, status }) => [term, status]), [["公園", "UNKNOWN"], ["難語", "UNKNOWN"]]);
  assert.equal((await queue()).due, 0);
  for (const eventId of events) assert.equal((await change({ action: "restore", eventId })).status, 204);
  assert.deepEqual(marks(), before);
  assert.equal((await queue()).due, 3);
  const later = await remove("mine-a", true);
  DB.sql.exec("UPDATE word_marks SET status='KNOWN' WHERE word_id='公園'");
  await change({ action: "restore", eventId: later });
  assert.equal(marks()[0].status, "KNOWN");
});
