import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryD1 } from "../tools/dev/d1.mjs";
import { readFileSync } from "node:fs";
test("D1 migration is repeatable and rejects orphan schedules", () => {
  const { sql: db } = memoryD1();
  const sql = readFileSync("migrations/0001_study.sql", "utf8");
  db.exec(sql);
  db.exec(sql);
  assert.throws(() => db.exec("INSERT INTO schedules VALUES ('missing','reading',0,0,'{}')"), /FOREIGN KEY/);
  db.close();
});

test("time only active review segments, discard idle gaps and cap long cards", async () => {
  const {reviewTimer} = await import("../src/features/flashcards/timer.ts");
  let time = 0;
  const timer = reviewTimer(() => time);
  timer.reset(true);
  time += 2400;
  timer.update(false);
  time += 15000;
  timer.update(true);
  time += 3600000;
  timer.update(true);
  time += 1100;
  assert.equal(timer.finish(),3500);
  timer.reset(true);
  time += 40000;
  timer.update(true);
  time += 35000;
  assert.equal(timer.finish(),60000);
});

test("unmarked definitions and edited sentences keep their visible text", async () => {
  const { cleanText, alignWords } = await import("../src/features/flashcards/definition.ts");
  assert.equal(cleanText("よむ[,よむ;k1] 【読[よ,よむ;k1]む】{ ★}\n\n{1. read}"), "よむ 【読む】 ★\n1. read");
  assert.equal(cleanText("本[ほん]です。\n\n[example]"),"本です。\n[example]");
  const book = ["本","ほん"];
  const tokens = [book,["です"],"。"];
  assert.deepEqual(alignWords("この本だ。",tokens),["この",book,"だ。"]);
});

test("review and edit keep definition breaks and separate joined dictionary entries", async () => {
  const { definitionParts, editableDefinition } = await import("../src/features/flashcards/definition.ts");
  const raw = "朝 ★★・ morning・ early (time)夜 (よる) ★★★・ night";
  const expected = "朝 ★★\n・ morning\n・ early (time)\n夜 (よる) ★★★\n・ night";
  assert.deepEqual(definitionParts(raw), [{ text: expected }]);
  assert.equal(editableDefinition(expected), expected);
  assert.equal(editableDefinition("一\r\n\r\n二<br>三・four"), "一\n\n二\n三・four");
  assert.deepEqual(definitionParts("a\n\n朝[あさ]<br/>b"), [{text:"a\n\n"}, {text:"朝",reading:"あさ"}, {text:"\nb"}]);
});

test("vocabulary shares pending work and retries failed preloads", async t => {
  const {QueryClient} = await import("@tanstack/react-query");
  const {wordsQuery} = await import("../src/features/vocabulary/data.ts");
  const client = new QueryClient();
  const fetch = t.mock.method(globalThis,"fetch",async () => Response.json([{word:"猫",reading:"ネコ",status:"known"}]));
  fetch.mock.mockImplementationOnce(async () => new Response(null,{status:503}));
  await assert.rejects(client.fetchQuery(wordsQuery));
  const pending = client.prefetchQuery(wordsQuery);
  const data = await client.fetchQuery(wordsQuery);
  await pending;
  assert.equal(data.index[0].fields[1],"ねこ");
  assert.equal(await client.fetchQuery(wordsQuery),data);
  assert.equal(fetch.mock.callCount(),2);
  client.clear();
});

test("preview and undo reuse media and keep the next grade on the restored revision", async t => {
  const {QueryClient} = await import("@tanstack/react-query");
  const {preview,restored,mediaQuery} = await import("../src/features/study/index.ts");
  const client = new QueryClient();
  const requests = t.mock.method(globalThis,"fetch",async ()=>new Response("test",{headers:{"Content-Type":"audio/mpeg"}}));
  const note = {ja:"朝",audio:"test.mp3",image:"",target:"朝",definition:""};
  const first = {id:"a",revision:4,note,due:2,reviewed:1,
    upcoming:[{...note,id:"b",revision:0,ja:"夜"}]};
  const audio = await client.fetchQuery(mediaQuery(first.note.audio));
  const next = preview(first);
  assert.equal(next.id,"b");
  assert.equal(next.reviewed,2);
  assert.equal(next.due,1);
  assert.equal(restored(first).revision,6);
  assert.equal(await client.fetchQuery(mediaQuery(restored(first).note.audio)),audio);
  assert.equal(requests.mock.callCount(),1);
  assert.equal(first.revision,4);
  client.clear();
});

test("saved grades refill the tail without replacing a later card or an undo", async () => {
  const { preview, replenish, restored } = await import("../src/features/study/index.ts");
  const items = Array.from("abcde", id => ({ id, revision: 0, ja: id }));
  const first = { id: "a", revision: 0, note: items[0], due: 5, reviewed: 0, upcoming: items.slice(1,4) };
  const saved = { ...preview(first), upcoming: items.slice(2) };
  const current = preview(preview(first));
  const filled = replenish(current, saved);
  assert.equal(filled.note, current.note);
  assert.equal(filled.reviewed, 2);
  assert.deepEqual(filled.upcoming.map(n => n.id), ["d", "e"]);
  const undo = restored(current);
  assert.equal(replenish(undo, saved), undo);
  const changed = { ...current, upcoming: [{ ...items[3], revision: 1 }] };
  assert.equal(replenish(changed, saved), changed);
});

test("a newly due card waits behind the card on screen", async t => {
  const { QueryClient } = await import("@tanstack/react-query");
  const { hold } = await import("../src/features/study/index.ts");
  const { queue } = await import("../src/features/study/queries.ts");
  const [a, b, c] = Array.from("abc", id => ({ id, revision: 0, ja: id }));
  const current = { id: "a", revision: 0, note: a, due: 2, reviewed: 0, wake: 1, upcoming: [b] };
  const saved = { id: "c", revision: 0, note: c, due: 3, reviewed: 1, wake: null, upcoming: [a, b] };
  const client = new QueryClient();
  t.after(() => client.clear());
  t.mock.method(globalThis, "fetch", async () => Response.json(saved));
  client.setQueryData(queue.queryKey, current);
  for (const next of [hold(current, saved), await client.fetchQuery(queue)]) {
    assert.equal(next.id, "a");
    assert.equal(next.note.ja, "a");
    assert.equal(next.due, 3);
    assert.deepEqual(next.upcoming.map(card => card.id), ["c", "b"]);
  }
  assert.equal(hold({ ...current, id: "gone" }, saved), saved);
  assert.equal(hold({ id: "", revision: 0, due: 0, reviewed: 1, wake: 1 }, saved), saved);
  assert.equal(hold(undefined, saved), saved);
  const finished = { due: 0, reviewed: 3, wake: null };
  assert.equal(hold(current, finished), finished);
});

test("preloading covers the whole due list with bounded concurrency and reuses cached images", async t => {
  const { QueryClient } = await import("@tanstack/react-query");
  const { mediaQuery, preloadImages } = await import("../src/features/study/queries.ts");
  const client = new QueryClient();
  t.after(() => client.clear());
  const names = Array.from({length:32}, (_,i) => i + ".webp");
  let active = 0;
  let peak = 0;
  let requests = 0;
  t.mock.method(globalThis, "fetch", async path => {
    if (path === "/api/today?images") return Response.json([...names, names[3]]);
    requests++;
    peak = Math.max(++active, peak);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return new Response("synthetic", { headers: { "Content-Type":"image/webp" } });
  });
  const first = await client.fetchQuery(mediaQuery(names[0]));
  await preloadImages(client, new AbortController().signal);
  assert.equal(await client.fetchQuery(mediaQuery(names[0])), first);
  assert.equal((await client.fetchQuery(mediaQuery(names.at(-1)))).name, names.at(-1));
  assert.equal(requests, names.length);
  assert.equal(peak, 2);
});

test("both halves reveal, then grade across the midpoint, leaving controls and scrolling alone", async t => {
  const { interactions } = await import("../src/features/flashcards/interactions.ts");
  class Target {
    constructor(button = false) { this.button = button; }
    closest() { return this.button; }
  }
  const article = { getBoundingClientRect: () => ({ left: 10, width: 300 }) };
  const root = { querySelector: () => article };
  const events = [];
  const bindings = {
    pointer: {}, flip: () => events.push("flip"), rate: index => events.push(index),
  };
  const fake = { addEventListener() {}, querySelector: () => null, getSelection: () => ({isCollapsed:true}) };
  Object.assign(globalThis,{ document: fake, window: fake, Element: Target });
  t.after(() => { delete globalThis.document; delete globalThis.window; delete globalThis.Element; });
  function tap(x, button = false, move = false, pointerType = "touch") {
    const event = {pointerId:1,clientX:x, clientY:100, timeStamp:100, isPrimary:true, button:0, target:new Target(button)};
    article.onpointerdown(event);
    if (move) article.onpointermove({...event,clientY:130});
    const before = events.length;
    article.onpointerup({...event,pointerType,timeStamp:175});
    if (before < 3) assert.equal(events.length, before + 1);
    article.onclick({...event,timeStamp:220});
  }
  interactions({...bindings, shown:false}).bind(root);
  tap(15);
  tap(160,false,false,"mouse");
  tap(305,false,false,"pen");
  tap(15,true);
  tap(305,false,true);
  interactions({...bindings, shown:true}).bind(root);
  for (const x of [15,159,160,305]) tap(x);
  tap(159,true);
  assert.deepEqual(events, ["flip","flip","flip",0,0,2,2]);
});

test("mining numbers leave modified shortcuts and composition alone", async () => {
  const { markShortcut, markable } = await import("../src/features/mining/marks.ts");
  assert.deepEqual(Array.from("12345", key => markShortcut({ key })), ["UNKNOWN","DECK","KNOWN","IGNORED",undefined]);
  for (const option of ["isComposing","altKey","ctrlKey","metaKey","shiftKey"])
    assert.equal(markShortcut({ key:"3",[option]:true }), undefined);
  assert.equal(markable("マジで"), true);
  assert.equal(markable("♪"), false);
});

test("3 marks the only coloured word when no word is pointed at", async () => {
  const { markedWord } = await import("../src/features/mining/marks.ts");
  assert.equal(markedWord("KNOWN", undefined, ["友達"]), "友達");
  assert.equal(markedWord("KNOWN", undefined, ["友達", "友達"]), "友達");
  assert.equal(markedWord("KNOWN", undefined, ["友達", "駅"]), undefined);
  assert.equal(markedWord("KNOWN", undefined, []), undefined);
  assert.equal(markedWord("KNOWN", "駅", ["友達"]), "駅");
  assert.equal(markedWord("KNOWN", "。", ["友達"]), undefined);
  for (const status of ["UNKNOWN", "DECK", "IGNORED"]) assert.equal(markedWord(status, undefined, ["友達"]), undefined);
});

test("the six listening bars follow frequency bands from low to high and stay flat in silence", async () => {
  const { spectrum } = await import("../src/features/flashcards/wave.ts");
  const rate = 24000;
  const tone = hz => Float32Array.from({ length: rate }, (_, i) => 0.5 * Math.sin(2 * Math.PI * hz * i / rate));
  const low = spectrum(tone(80), rate);
  const high = spectrum(tone(8000), rate);
  assert.equal(low.length, 24 * 6);
  const frame = (values, at) => [...values.slice(at * 6, at * 6 + 6)];
  assert.equal(frame(low, 12).indexOf(Math.max(...frame(low, 12))), 0);
  assert.equal(frame(high, 12).indexOf(Math.max(...frame(high, 12))), 5);
  assert.deepEqual(frame(low, 12).slice(2), [0, 0, 0, 0]);
  assert.ok([...spectrum(new Float32Array(rate), rate)].every(value => value === 0));
  const half = tone(600);
  half.fill(0, rate / 2);
  assert.ok(frame(spectrum(half, rate), 6).some(value => value > 0.5));
  assert.deepEqual(frame(spectrum(half, rate), 20), [0, 0, 0, 0, 0, 0]);
  const mixed = tone(600).map((value, i) => value + 0.05 * (Math.sin(2 * Math.PI * 80 * i / rate) + Math.sin(2 * Math.PI * 8000 * i / rate)));
  const [lowest, , middle, , , highest] = frame(spectrum(mixed, rate), 12);
  assert.ok(middle > 0.95 && lowest < 0.15 && highest < 0.15);
});

test("shake detection ignores single peaks and stops on cleanup", async t => {
  const { listenForShake } = await import("../src/features/flashcards/gestures.ts");
  const target = new EventTarget();
  globalThis.window = target;
  globalThis.document = { hidden: false, querySelector: () => null };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  let undos = 0;
  const stop = listenForShake(() => undos++);
  function peak(time) {
    for (const x of [10, 30]) {
      const event = new Event("devicemotion");
      Object.defineProperty(event, "timeStamp", { value: time });
      event.accelerationIncludingGravity = { x, y: 0, z: 0 };
      target.dispatchEvent(event);
    }
  }
  peak(100);
  assert.equal(undos, 0);
  peak(300);
  assert.equal(undos, 1);
  stop();
  peak(3000);
  peak(3200);
  assert.equal(undos, 1);
});

test("review shortcuts follow the active side and leave editing and dialogs alone", async t => {
  const { interactions } = await import("../src/features/flashcards/interactions.ts");
  const events = [];
  let dialog = false;
  globalThis.document = { querySelector: () => dialog };
  globalThis.HTMLButtonElement = class {};
  globalThis.HTMLElement = class {};
  t.after(() => { delete globalThis.document; delete globalThis.HTMLButtonElement; delete globalThis.HTMLElement; });
  function press(key, state = {}) {
    interactions({
      flip: () => events.push("flip"), rate: index => events.push(index), manualPlay: () => events.push("play"),
      cancel: () => events.push("cancel"), ...state,
    }).key({ key, code: key === " " ? "Space" : key, preventDefault() {} });
  }
  press(" ");
  press(" ", { shown: true });
  for (const key of ["1", "2", "3", "4"]) press(key, { shown: true });
  press("r");
  press("r", { editing: true });
  press("Escape", { editing: true });
  press("r", { saving: true });
  dialog = true;
  press(" ");
  assert.deepEqual(events, ["flip", 2, 0, 2, 2, "play", "cancel"]);
});
