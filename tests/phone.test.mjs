import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createContext, runInContext } from "node:vm";
import { coreBridge, coreScript } from "../tools/phone/core.mjs";
import { studyFixture } from "../tools/dev/study.mjs";
import { origin } from "../worker/auth.ts";
import worker from "../worker/index.ts";
import { api } from "../src/contracts.ts";

const script = await coreScript();

function phone(clock) {
  const context = createContext({ newId: randomUUID });
  runInContext(script, context);
  if (clock) {
    context.clock = clock;
    runInContext("Date.now = () => clock.now", context);
  }
  const call = (name, ...values) => {
    context.input = JSON.stringify(values);
    const text = runInContext(`JSON.stringify(core.${name}(...JSON.parse(input)))`, context);
    return text === undefined ? undefined : JSON.parse(text);
  };
  return new Proxy({}, { get: (_, name) => (...values) => call(name, ...values) });
}

function setup(t) {
  const study = studyFixture({ sample: true });
  t.after(() => study.close());
  const post = async (path, body) => {
    const response = await study.handle(new Request(origin + path, { method: "POST", headers: { Origin: origin }, body: JSON.stringify(body) }));
    const text = await response.text();
    return { status: response.status, body: text && JSON.parse(text) };
  };
  const send = text => post(api.phone, JSON.parse(text));
  async function sync(core, library = true) {
    const { status, body } = await send(core.request(library));
    assert.equal(status, 200);
    return core.receive(JSON.stringify(body)).skipped;
  }
  return { study, sql: study.DB.sql, post, send, sync };
}

function answer(core, correct = true) {
  core.state();
  core.resume();
  core.flip();
  core.grade(correct);
  return core.state();
}

test("a phone review matches the website, card for card", async t => {
  const { sync, post, sql } = setup(t);
  const core = phone();
  assert.equal(core.state().ready, false);
  await sync(core);
  const web = (await post(api.today)).body;
  const first = core.state();
  assert.equal(first.due, web.due);
  assert.ok(first.card.key.startsWith(web.id));
  core.resume();
  assert.equal(core.flip(), undefined);
  assert.equal(core.state().shown, true);
  core.grade(true);
  const [{ at }] = JSON.parse(core.save()).entries;
  const local = JSON.parse(core.save());
  assert.equal(await sync(core), 0);
  const row = sql.prepare("SELECT s.state_json,s.due_ms,r.reviewed_ms,r.event_json FROM schedules s JOIN reviews r USING(card_id) WHERE card_id=?").get(web.id);
  assert.equal(row.reviewed_ms, at);
  assert.equal(local.entries.length, 1);
  assert.equal(JSON.parse(row.event_json).evidence.device, "phone");
  assert.equal(JSON.parse(core.save()).entries.length, 0);
  const after = (await post(api.today)).body;
  assert.ok(core.state().card.key.startsWith(after.id));
  assert.equal(core.state().reviewed, after.reviewed);
});

test("offline grades keep their time, survive a restart, and arrive once", async t => {
  const { sync, send, sql } = setup(t);
  const clock = { now: Date.now() - 3600000 };
  const core = phone(clock);
  await sync(core);
  const { due } = core.state();
  for (let i = 0; i < due; i++) {
    clock.now += 5000;
    answer(core, i > 0);
  }
  assert.equal(core.state().unsent, due);
  const restarted = phone(clock);
  restarted.open(core.save());
  assert.equal(restarted.state().unsent, due);
  assert.equal(restarted.state().reviewed, core.state().reviewed);
  const body = restarted.request(true);
  assert.equal((await send(body)).status, 200);
  restarted.failed();
  assert.equal(restarted.state().unsent, due);
  assert.equal(await sync(restarted), 0);
  assert.equal(restarted.state().unsent, 0);
  const times = sql.prepare("SELECT reviewed_ms FROM reviews ORDER BY seq").all().map(row => row.reviewed_ms);
  assert.equal(times.length, due);
  assert.equal(times.at(-1), clock.now);
  assert.equal(times.at(-1) - times[0], (due - 1) * 5000);
});

test("the phone and the server compute the same schedule", async t => {
  const { sync, sql } = setup(t);
  const core = phone();
  await sync(core);
  answer(core);
  const { entries: [{ event }] } = JSON.parse(core.save());
  await sync(core, false);
  const wake = core.state().wake;
  assert.equal(sql.prepare("SELECT due_ms FROM schedules WHERE card_id=?").get(event.id).due_ms, wake);
});

test("undo works before sending, while sending and after sending", async t => {
  const { sync, send, sql } = setup(t);
  const core = phone();
  await sync(core);
  const start = core.state();
  const same = () => {
    const now = core.state();
    assert.equal(now.due, start.due);
    assert.equal(now.reviewed, start.reviewed);
    assert.equal(now.undoable, false);
    assert.equal(now.card.sentence, start.card.sentence);
  };
  answer(core);
  core.undo();
  same();
  assert.equal(core.state().unsent, 0);
  answer(core);
  const reply = await send(core.request(false));
  core.undo();
  core.receive(JSON.stringify(reply.body));
  same();
  assert.equal(core.state().unsent, 1);
  await sync(core);
  same();
  answer(core);
  await sync(core);
  core.undo();
  same();
  const again = core.request(true);
  await send(again);
  core.failed();
  assert.equal(await sync(core), 0);
  same();
  assert.equal(sql.prepare("SELECT count(*) n FROM reviews WHERE event_json->>'$.undone' IS NULL").get().n, 0);
});

test("removing and restoring cards reaches the server", async t => {
  const { sync, post, sql } = setup(t);
  await post(api.generated, { action: "switch", on: true });
  const core = phone();
  await sync(core);
  while (!core.state().card.removable) answer(core);
  answer(core, false);
  core.undo();
  const { due, card } = core.state();
  assert.equal(card.removable, true);
  core.flip();
  core.remove("known");
  assert.equal(core.state().due, due - 1);
  await sync(core);
  const known = () => sql.prepare("SELECT count(*) n FROM word_marks WHERE status='KNOWN'").get().n;
  assert.equal(known(), 1);
  core.undo();
  assert.equal(core.state().card.sentence, card.sentence);
  await sync(core);
  assert.equal(known(), 0);
  core.flip();
  core.remove("delete");
  await sync(core);
  assert.equal((await post(api.deleted, { action: "list" })).body.length, 1);
  core.undo();
  core.flip();
  core.remove("forget");
  await sync(core);
  const unknown = () => sql.prepare("SELECT count(*) n FROM word_marks WHERE status='UNKNOWN'").get().n;
  assert.equal(unknown(), 1);
  core.undo();
  await sync(core);
  assert.equal(unknown(), 0);
  assert.equal((await post(api.deleted, { action: "list" })).body.length, 0);
});

test("a card reviewed on the website later keeps the newer review", async t => {
  const { sync, post, sql } = setup(t);
  const clock = { now: Date.now() - 60000 };
  const core = phone(clock);
  await sync(core);
  const { body: web } = await post(api.today);
  answer(core, false);
  await post(api.rate, { id: web.id, revision: web.revision, rating: 3, elapsedMs: 1000 });
  assert.equal(await sync(core), 1);
  assert.equal(sql.prepare("SELECT count(*) n FROM reviews").get().n, 1);
});

test("a new card set aside by the server still counts when graded offline", async t => {
  const { sync, post, sql } = setup(t);
  await post(api.generated, { action: "switch", on: true });
  const core = phone();
  await sync(core);
  while (!core.state().card.removable) answer(core);
  sql.exec("UPDATE schedules SET suspended=1 WHERE card_id GLOB 'gen-*'");
  answer(core);
  assert.equal(await sync(core), 0);
});

test("the front follows the prompt setting and missing audio", async t => {
  const core = phone();
  const card = { id: "a", due: 1, state: JSON.stringify({ due: 0, stability: 0, difficulty: 0, elapsed_days: 0, scheduled_days: 0, learning_steps: 0, reps: 0, lapses: 0, state: 0 }),
    ja: "申し込みには紙を用いてください。", target: "用いる", definition: "日本語[にほんご]", audio: "a.mp3", image: "", analysis: null, written: 0, first: null };
  const weights = JSON.stringify((await import("ts-fsrs")).generatorParameters().w);
  const show = card => core.open(JSON.stringify({ entries: [], sent: 0, library: { at: Date.now(), weights, reviewed: 0, slots: 0, wake: null, cards: [card] } }));
  show(card);
  assert.equal(core.state().card.prompt, "audio");
  core.readInstead();
  assert.equal(core.state().card.prompt, "text");
  assert.equal(core.state().card.before, "用いる");
  assert.deepEqual(core.state().card.definition[1], { text: "日本語", reading: "にほんご" });
  assert.deepEqual(core.state().card.kanji, []);
  show({ ...card, target: "国民" });
  assert.deepEqual(core.state().card.kanji, [{ kanji: "国", meaning: "country" }, { kanji: "民", meaning: "people" }]);
  const removable = first => {
    show({ ...card, id: "gen-a", first });
    return core.state().card.removable;
  };
  assert.deepEqual([null, Date.now()].map(removable), [true, false]);
  show({ ...card, written: 1 });
  const { prompt, before, word } = core.state().card;
  assert.deepEqual([prompt, before, word], ["written", "申し込みには紙を", "用い"]);
  core.setWordFirst(true);
  assert.equal(core.state().card.before, "用いる");
});

test("phone sync refuses bad input, and a visit extends the sign-in", async t => {
  const { study, post } = setup(t);
  for (const body of [{}, { events: [], library: 1 }, { library: false, events: [{ kind: "grade", eventId: "x" }] },
    { library: false, events: Array(21).fill({ kind: "undo", eventId: randomUUID() }) }])
    assert.equal((await post(api.phone, body)).status, 400);
  const value = randomUUID();
  const digest = createHash("sha256").update(value).digest("hex");
  study.DB.sql.prepare("INSERT INTO sessions VALUES(?,'sample',?)").run(digest, Date.now() + 86400000);
  const visit = async () => (await worker.fetch(new Request(origin + api.phone, {
    method: "POST", headers: { Origin: origin, Cookie: "__Host-kotoba=" + value }, body: '{"events":[],"library":false}',
  }), study)).headers.get("Set-Cookie");
  assert.match(await visit(), /Max-Age=604800/);
  assert.equal(await visit(), null);
  assert.ok(study.DB.sql.prepare("SELECT expires FROM sessions WHERE digest=?").get(digest).expires > Date.now() + 6 * 86400000);
});

test("Swift gets a method and types for everything the phone core offers", () => {
  const swift = coreBridge();
  for (const part of ["func grade(_ correct: Bool)", "func state() throws -> ReviewState", "let card: ReviewCard?", "enum PhoneRemoval: String"])
    assert.ok(swift.includes(part), part);
});
