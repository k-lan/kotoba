import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generatorParameters } from "ts-fsrs";
import { create } from "../worker/create.ts";
import { media, today, rate } from "../worker/study.ts";
import { database } from "./database.mjs";

function collection(t) {
  const db = database();
  t.after(() => db.sql.close());
  for (const migration of ["0001_study", "0003_fsrs", "0005_lookup", "0006_review_time", "0007_intelligence"])
    db.sql.exec(readFileSync("migrations/" + migration + ".sql", "utf8"));
  db.sql.prepare("INSERT INTO fsrs_models VALUES('a','FSRS-6',?,'{}')").run(JSON.stringify(generatorParameters().w));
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
  assert.deepEqual(await add(), { added: true });
  const { id, note, due } = await (await today(db)).json();
  assert.equal(due, 1);
  assert.equal(note.ja, "朝です。");
  assert.equal(note.target, "朝");
  assert.equal(note.definition, "あさ");
  assert.equal(await (await media(db, bucket, note.audio)).text(), "soundtrack");
  assert.equal(await (await media(db, bucket, note.image)).text(), "frame");
  const grade = { json: () => ({ id, revision: 0, rating: 3 }) };
  assert.equal((await rate(db, grade)).status, 200);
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
  assert.deepEqual(await add(draft), { added: true });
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
