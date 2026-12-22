import { test } from "node:test";
import assert from "node:assert/strict";
import { studyFixture } from "../tools/dev/study.mjs";
import { api } from "../src/contracts.ts";
import { origin } from "../worker/auth.ts";

function client(t) {
  const fixture = studyFixture({ sample: true });
  t.after(fixture.close);
  return async (path, data) => {
    const body = data instanceof FormData ? data : JSON.stringify(data);
    const request = new Request(origin + path, { method: "POST", headers: { origin }, body });
    if (body) request.headers.set("Content-Length", (await request.clone().arrayBuffer()).byteLength);
    return fixture.handle(request);
  };
}

test("the mining library pages through new cards, preserving source, time and undo", async (t) => {
  const post = client(t);
  const page = async (query = "") => (await post(api.cards + query)).json();
  assert.deepEqual(await page(), { items: [], next: null });
  for (let i = 0; i < 21; i++) {
    const form = new FormData();
    form.set("ja", "例文" + i);
    assert.equal((await (await post(api.create, form)).json()).added, true);
  }
  const movie = new FormData();
  movie.set("ja", "朝だ。");
  movie.set("source", "mkv");
  movie.set("startMs", "1234");
  movie.set("frameMs", "1500");
  movie.set("endMs", "2345");
  const { receipt } = await (await post(api.create, movie)).json();
  const { items, next } = await page();
  assert.equal(items.length, 20);
  assert.equal(items[0].source, "mkv");
  assert.equal(items[0].startMs, 1234);
  assert.equal(items[1].source, "card");
  assert.equal(JSON.stringify(items).includes(receipt.split("/")[1]), false);
  assert.equal((await post(api.undoCreation, { receipt })).status, 409);
  assert.equal((await post(api.undoCreation, { receipt, source: "mkv" })).status, 204);
  const more = await page("?before=" + next);
  assert.deepEqual(
    more.items.map((item) => item.ja),
    ["例文1", "例文0"],
  );
  assert.equal(more.next, null);
  assert.equal((await page()).items[0].ja, "例文20");
  assert.equal((await post(api.cards + "?before=-3")).status, 400);
});

test("word list previews are bounded and read only", async (t) => {
  const post = client(t);
  const before = await (await post(api.today)).json();
  const rows = await (await post(api.examples, ["朝", "雨", "unknown"])).json();
  assert.deepEqual(rows.map((row) => row.sentence).sort(), ["朝になった。", "雨が降っている。"]);
  assert.equal((await post(api.examples, Array(51).fill("朝"))).status, 400);
  assert.deepEqual(await (await post(api.today)).json(), before);
});

test("missed expressions use a separate history and retries keep one entry", async (t) => {
  const post = client(t);
  const before = await (await post(api.words)).json();
  const entry = { id: "test", english: "It might rain.", context: "Going out", notes: "雨かも" };
  const save = (data) => post(api.expressions, { action: "save", entries: [data] });
  assert.equal((await save({ ...entry, english: " " })).status, 400);
  assert.deepEqual(await (await save(entry)).json(), { added: 1 });
  assert.deepEqual(await (await save(entry)).json(), { added: 0 });
  const entries = await (await post(api.expressions, { action: "list" })).json();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].notes, entry.notes);
  assert.deepEqual(await (await post(api.words)).json(), before);
  assert.equal((await (await post(api.cards)).json()).items.length, 0);
});

test("vocabulary exclusions are reversible without changing the source, schedules or review evidence", async t => {
  const post = client(t);
  const words = async () => (await post(api.words)).json();
  const original = await words();
  const today = await (await post(api.today)).json();
  const update = choice => post(api.wordChoice,{id:"雨",choice});
  assert.equal((await update("KNOWN")).status,400);
  assert.equal((await post(api.wordChoice,{id:"missing",choice:"include"})).status,404);
  assert.equal((await update("exclude")).status,200);
  assert.deepEqual((await words()).find(w=>w.id==="雨"),{...original.find(w=>w.id==="雨"),choice:"exclude"});
  assert.equal((await update(null)).status,200);
  assert.deepEqual(await words(),original);
  assert.deepEqual(await (await post(api.today)).json(),today);
});

test("every due image is listed, and a newly reviewed target can accumulate vocabulary evidence", async t => {
  const post = client(t);
  for (let i=0;i<26;i++) {
    const form = new FormData();
    form.set("ja","景色"+i);
    form.set("target","景色");
    form.set("image",new File(["sample"+i],"sample.jpg",{type:"image/jpeg"}));
    assert.ok((await post(api.create,form)).ok);
  }
  const list = async () => (await post(api.today+"?images")).json();
  const today = await (await post(api.today)).json();
  assert.equal(today.upcoming.length,23);
  assert.equal((await list()).length,26);
  const {id,revision} = today.upcoming.find(n=>n.image);
  const grade = await (await post(api.rate,{id,revision,rating:3,evidence:{prompt:"text"}})).json();
  assert.equal((await list()).length,25);
  const progress = async () => (await (await post(api.progress)).json()).reviews;
  assert.equal((await progress())[0].id,"mined:景色");
  assert.equal((await progress())[0].listeningDays,0);
  assert.equal((await post(api.undo,{eventId:grade.eventId})).status,204);
  assert.equal((await list()).length,26);
  assert.deepEqual(await progress(),[]);
});
