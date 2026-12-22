import { test } from "node:test";
import assert from "node:assert/strict";
import { create, undoCreation } from "../worker/create.ts";
import { media, today, rate } from "../worker/study.ts";
import { addModel, database } from "./database.mjs";

function collection(t) {
  const db = database("0001_study", "0003_fsrs", "0005_lookup", "0006_review_time", "0007_intelligence", "0008_evidence", "0009_language", "0010_media_cleanup", "0012_vocabulary", "0013_word_marks");
  t.after(() => db.sql.close());
  addModel(db);
  return db;
}

async function upload(fields) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  const request = new Request("https://example.org/api/create", { method: "POST", body });
  request.headers.set("Content-Length", (await request.clone().arrayBuffer()).byteLength);
  return request;
}

test("new listening cards enter the review queue, reuse both media ranges and preserve grades on retry", async t => {
  const db = collection(t);
  const packs = new Map();
  const bucket = {
    put(key, pack) { packs.set(key, pack); },
    get(key, {range}) { return { body: packs.get(key).slice(range.offset, range.offset + range.length) }; },
  };
  const fields = {
    ja: " 朝です。 ", target: " 朝 ", definition: "あさ",
    image: new File(["frame"], "input.jpg", { type: "image/jpeg" }),
    audio: new File(["soundtrack"], "input.mp3", { type: "audio/mpeg" }),
  };
  const add = async () => (await create(db, bucket, await upload(fields))).json();
  const receipt = await add();
  assert.equal(receipt.added, true);
  const { id, note, due } = await (await today(db)).json();
  assert.equal(due, 1);
  assert.equal(note.ja, "朝です。");
  assert.equal(note.target, "朝");
  assert.equal(note.definition, "あさ");
  assert.equal(await (await media(db, bucket, note.audio)).text(), "soundtrack");
  assert.equal(await (await media(db, bucket, note.image)).text(), "frame");
  const grade = { json: () => ({ id, revision: 0, rating: 3 }) };
  assert.equal((await rate(db, grade)).status, 200);
  assert.equal((await undoCreation(db, bucket, undoRequest(receipt))).status, 409);
  assert.deepEqual(await add(), { added: false });
  assert.equal(packs.size, 1);
  assert.equal(db.sql.prepare("SELECT revision FROM schedules WHERE skill='listening'").get().revision, 1);
});

test("YouTube context retains the final clip once, without share links or unrelated query parameters", async t => {
  const db = collection(t);
  let bytes;
  const bucket = { put(key, pack) { bytes = pack; }, get() { return { body: bytes }; } };
  const draft = {
    ja: "朝だ。", target: "朝", audio: new File(["sound"], "a.webm", { type: "audio/webm" }),
    source: "youtube:example_123", startMs: "1000", endMs: "3200", frameMs: "2000",
  };
  for (const change of [{ source: draft.source + "?si=secret" }, { frameMs: "3200" }, { endMs: "61001" }, { startMs: "-1" }])
    assert.equal((await create(db, bucket, await upload({ ...draft, ...change }))).status, 400);
  const add = async fields => (await create(db, bucket, await upload(fields))).json();
  assert.equal((await add(draft)).added, true);
  assert.deepEqual(await add({ ...draft, frameMs: "1250" }), { added: false });
  const { source, raw, audio } = db.sql.prepare("SELECT source,raw,audio FROM contexts").get();
  const response = await media(db, bucket, audio);
  assert.equal(response.headers.get("content-type"), "audio/webm");
  assert.equal(await response.text(), "sound");
  assert.equal(source, draft.source);
  const { startMs, endMs, frameMs } = JSON.parse(raw);
  assert.deepEqual([startMs, endMs, frameMs], [1000, 3200, 2000]);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM occurrences WHERE position=-1").get().n, 1);
});

test("manual text cards need no media and malformed uploads fail before writing data", async t => {
  const db = collection(t);
  const invalid = new File(["bad"], "video.mkv", { type: "video/x-matroska" });
  assert.equal((await create(db, {}, await upload({ ja: " " }))).status, 400);
  assert.equal((await create(db, {}, await upload({ ja: "朝", audio: invalid }))).status, 415);
  const large = await upload({ ja: "朝" });
  large.headers.set("Content-Length", 9000000);
  assert.equal((await create(db, {}, large)).status, 413);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM cards").get().n, 0);
  assert.equal((await create(db, {}, await upload({ ja: "朝" }))).status, 200);
  assert.equal(db.sql.prepare("SELECT skill FROM schedules").get().skill, "reading");
});

test("rejecting a media row rolls back the card, schedule and uploaded pack", async t => {
  const db = collection(t);
  const packs = new Map();
  db.sql.exec("CREATE TRIGGER reject_media BEFORE INSERT ON media BEGIN SELECT RAISE(ABORT, 'media unavailable'); END;");
  const draft = { ja: "朝", audio: new File(["sound"], "a.mp3", { type: "audio/mpeg" }) };
  const unavailable = { put() { throw new Error("storage unavailable"); } };
  await assert.rejects(create(db, unavailable, await upload(draft)), /storage unavailable/);
  const bucket = {
    put(key, bytes) { packs.set(key, bytes); },
    delete(key) { packs.delete(key); },
  };
  await assert.rejects(create(db, bucket, await upload(draft)), /media unavailable/);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM cards").get().n, 0);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM schedules").get().n, 0);
  assert.equal(packs.size, 0);
});

test("concurrent duplicate submissions retain only the winning pack", async t => {
  const db = collection(t);
  const packs = new Map();
  const bucket = {
    put(key, bytes) { packs.set(key, bytes); },
    delete(key) { packs.delete(key); },
  };
  const draft = { ja: "夜", image: new File(["scene"], "b.png", { type: "image/png" }) };
  const second = await upload(draft);
  const first = await upload(draft);
  async function put(key, bytes) {
    bucket.put(key, bytes);
    await create(db, bucket, second);
  }
  assert.deepEqual(await (await create(db, { ...bucket, put }, first)).json(), { added: false });
  const row = db.sql.prepare("SELECT pack FROM media").get();
  assert.deepEqual([...packs.keys()], ["v1/" + row.pack]);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM cards").get().n, 1);
});

function undoRequest(data) {
  return new Request("https://example.org/api/create/undo", { method: "POST", body: JSON.stringify(data) });
}

test("undo removes only the selected creation, its media and vocabulary context, even after a duplicate", async t => {
  const db = collection(t);
  const packs = new Map();
  const bucket = {
    put(key, bytes) { packs.set(key, bytes); },
    delete(key) { packs.delete(key); },
  };
  const add = async ja => (await create(db, bucket, await upload({
    ja, target: "朝", audio: new File(["a"], "a.mp3", { type: "audio/mpeg" }),
    image: new File(["b"], "b.jpg", { type: "image/jpeg" }),
  }))).json();
  const undo = async data => (await undoCreation(db, bucket, undoRequest(data))).status;
  const first = await add("朝です。");
  const other = await add("朝でした。");
  assert.deepEqual(await add("朝です。"), { added: false });
  assert.equal(await undo({}), 400);
  assert.equal(await undo({ receipt: "deck" }), 400);
  assert.equal(await undo({ receipt: first.receipt.split("/")[0] + "/" + other.receipt.split("/")[1] }), 409);
  assert.equal(packs.size, 2);
  assert.equal(await undo(first), 204);
  assert.equal(await undo(first), 409);
  for (const table of ["cards", "contexts", "occurrences", "schedules"])
    assert.equal(db.sql.prepare("SELECT count(*) n FROM " + table).get().n, 1);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM media").get().n, 2);
  assert.deepEqual([...packs.keys()], ["v1/mining/" + other.receipt.split("/")[1]]);
  assert.equal((await (await today(db)).json()).note.ja, "朝でした。");
  const again = await add("朝です。");
  assert.notEqual(first.receipt, again.receipt);
  assert.equal(await undo(first), 409);
  assert.equal(await undo(again), 204);
  assert.equal(await undo(other), 204);
  assert.equal(packs.size, 0);
});

test("manual undo protects edits, expired saves and failed transactions", async t => {
  const db = collection(t);
  const add = async ja => (await create(db, {}, await upload({ ja }))).json();
  const undo = async data => (await undoCreation(db, {}, undoRequest(data))).status;
  const edited = await add("朝");
  db.sql.exec("UPDATE cards SET sentence='朝です。'");
  assert.equal(await undo(edited), 409);
  const expired = await add("昼");
  db.sql.exec("UPDATE contexts SET recorded_ms=0");
  assert.equal(await undo(expired), 409);
  const fresh = await add("夜");
  db.sql.exec("CREATE TRIGGER stop_delete BEFORE DELETE ON cards BEGIN SELECT RAISE(ABORT, 'stop'); END;");
  await assert.rejects(undo(fresh), /stop/);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM schedules").get().n, 3);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM contexts WHERE card_id IS NULL").get().n, 0);
  db.sql.exec("DROP TRIGGER stop_delete");
  assert.equal(await undo(fresh), 204);
  assert.equal((await (await today(db)).json()).due, 2);
});

test("browser imports carry the saved video source through undo, including after switching videos", async t => {
  const { createCard, undoCreation: undo } = await import("../src/features/study/index.ts");
  const { studyFixture } = await import("../tools/dev/study.mjs");
  const fixture = studyFixture();
  t.after(fixture.close);
  t.mock.method(globalThis, "fetch", async (path, options) => {
    const origin = "https://fluffest.com";
    const request = new Request(origin + path, { ...options, headers: { origin } });
    request.headers.set("Content-Length", (await request.clone().arrayBuffer()).byteLength);
    return fixture.handle(request);
  });
  const add = source => createCard({
    ja: source, target: "朝", definition: "",
    origin: { source, startMs: 500, endMs: 1000, frameMs: 750 },
  });
  const first = await add("youtube:sample_A-12");
  const next = await add("youtube:sample_B-34");
  assert.equal(first.source, "youtube:sample_A-12");
  assert.equal(await undo(first.receipt, next.source), false);
  assert.equal(await undo(next.receipt, next.source), true);
  assert.equal(await undo(first.receipt, first.source), true);
});

test("undo commits once and a later save retries failed media cleanup without deleting a replacement", async t => {
  const db = collection(t);
  const packs = new Map();
  const bucket = {
    put(key, bytes) { packs.set(key, bytes); },
    delete(key) { packs.delete(key); },
  };
  const add = async () => (await create(db, bucket, await upload({
    ja: "朝です。", audio: new File(["clip"], "audio.mp3", { type: "audio/mpeg" }),
  }))).json();
  const first = await add();
  t.mock.method(console, "warn", () => {});
  const unavailable = { delete() { throw new Error("R2 unavailable"); } };
  assert.equal((await undoCreation(db, unavailable, undoRequest(first))).status, 204);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM cards").get().n, 0);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM pending_media_deletes").get().n, 1);
  assert.equal(packs.size, 1);
  const next = await add();
  assert.equal(db.sql.prepare("SELECT count(*) n FROM pending_media_deletes").get().n, 0);
  assert.equal((await undoCreation(db, bucket, undoRequest(first))).status, 409);
  assert.deepEqual([...packs.keys()], ["v1/mining/" + next.receipt.split("/")[1]]);
});

test("quick save skips active alternate spellings and the editor can add another example", async t => {
  const db = collection(t);
  const assets = { fetch: async () => Response.json({
    entries: [[1,"いたす","いたす",["致す"]],[2,"橋","はし",["橋"]],[3,"箸","はし",["箸"]]],
  }) };
  const add = async (ja,target,checkTarget="1") => (await create(db,{},await upload({ja,target,checkTarget}),assets)).json();
  assert.equal((await add("ご連絡いたします。","いたす")).added,true);
  assert.deepEqual(await add("お願い致します。","致す"), {added:false,existingTarget:"いたす"});
  assert.equal((await add("お願い致します。","致す","0")).added,true);
  assert.equal((await add("橋を渡る。","橋")).added,true);
  assert.equal((await add("箸を取る。","箸")).added,true);
  assert.equal((await add("はしです。","はし")).added,true);
  db.sql.exec("UPDATE schedules SET suspended=1");
  assert.equal((await add("失礼致します。","致す")).added,true);
});

test("quick save adds the dictionary reading and meaning, and other saves keep what was typed", async t => {
  const { dictionaryAssets } = await import("../tools/dev/study.mjs");
  const db = collection(t);
  const assets = dictionaryAssets();
  const add = async (fields, from = assets) => {
    assert.equal((await (await create(db, {}, await upload(fields), from)).json()).added, true);
    return db.sql.prepare("SELECT definition FROM cards WHERE sentence=?").get(fields.ja).definition;
  };
  assert.equal(await add({ ja: "後から要約を確認する。", target: "要約", checkTarget: "1" }), "ようやく\nsummary; digest");
  assert.match(await add({ ja: "とてもきれい。", target: "とても", checkTarget: "1" }), /^[a-z(]/);
  assert.match(await add({ ja: "テレビを見る。", target: "テレビ", checkTarget: "1" }), /^[a-z(]/i);
  assert.equal(await add({ ja: "単語なし。", target: "", checkTarget: "1" }), "");
  assert.equal(await add({ ja: "見つからない。", target: "ぬぬぬぬ", checkTarget: "1" }), "");
  assert.equal(await add({ ja: "手で書いた。", target: "会話", definition: "talk", checkTarget: "1" }), "talk");
  assert.equal(await add({ ja: "編集で保存。", target: "解説" }), "");
  const heads = { fetch: async url => String(url).includes("/dict/") ? new Response(null, { status: 500 }) : assets.fetch(url) };
  assert.equal(await add({ ja: "辞書が落ちた。", target: "用語", checkTarget: "1" }, heads), "");
});

test("a new card moves its word to learning, never lowers a known one, and undo restores it", async t => {
  const { studyFixture } = await import("../tools/dev/study.mjs");
  const { api } = await import("../src/contracts.ts");
  const { captionWords } = await import("../src/features/vocabulary/coverage.ts");
  const { summarize } = await import("../src/features/vocabulary/learning.ts");
  const fixture = studyFixture();
  t.after(fixture.close);
  const { sql } = fixture.DB;
  const send = async (path, body) => {
    const origin = "https://fluffest.com";
    const request = new Request(origin + path, { method: "POST", body, headers: { origin } });
    request.headers.set("Content-Length", (await request.clone().arrayBuffer()).byteLength);
    return fixture.handle(request);
  };
  const add = async target => {
    const form = new FormData();
    form.set("ja", target + "の例文。");
    form.set("target", target);
    return (await send(api.create, form)).json();
  };
  const undo = async ({ receipt }) => (await send(api.undoCreation, JSON.stringify({ receipt }))).status;
  const states = async () => {
    const words = await (await send(api.words)).json();
    const progress = summarize(await (await send(api.progress, "{}")).json());
    return Object.fromEntries(captionWords(words, progress).map(({ word, status }) => [word, status]));
  };
  const word = sql.prepare("INSERT INTO vocabulary VALUES(?,?,'',?)");
  for (const [term, status] of [["既知", "KNOWN"], ["未知", "UNKNOWN"], ["印", "UNKNOWN"], ["覚", "UNKNOWN"]]) word.run(term, term, status);
  sql.exec("INSERT INTO word_marks VALUES('印','UNKNOWN',4),('覚','KNOWN',0)");
  const before = await states();
  const saved = [];
  for (const target of ["既知", "未知", "印", "覚", "内臓"]) saved.push(await add(target));
  assert.deepEqual(await states(), { 既知: "KNOWN", 未知: "DECK", 印: "DECK", 覚: "KNOWN", 内臓: "DECK" });
  assert.equal(sql.prepare("SELECT after_seq FROM word_marks WHERE word_id='印'").get().after_seq, 4);
  await send(api.wordChoice, JSON.stringify({ word: "未知", reading: "", status: "UNKNOWN" }));
  assert.equal((await states()).未知, "UNKNOWN");
  sql.exec("DELETE FROM word_marks WHERE word_id='未知'");
  for (const receipt of saved) assert.equal(await undo(receipt), 204);
  assert.deepEqual(await states(), before);
});

test("saving a card also lists words from earlier cards that were never reviewed", async t => {
  const db = collection(t);
  const assets = { fetch: async () => Response.json({ entries: [[1, "内臓", "ないぞう", ["内臓"]]] }) };
  const add = async target => (await create(db, {}, await upload({ ja: target + "だ。", target }), assets)).json();
  assert.equal((await add("心臓")).added, true);
  db.sql.exec("DELETE FROM vocabulary");
  assert.equal((await add("内臓")).added, true);
  assert.deepEqual(db.sql.prepare("SELECT term,reading FROM vocabulary ORDER BY term").all().map(row => ({ ...row })),
    [{ term: "内臓", reading: "ないぞう" }, { term: "心臓", reading: "" }]);
});
