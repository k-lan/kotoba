import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addModel, database } from "./database.mjs";
import { createHash } from "node:crypto";
import { origin, authenticate, session, logout } from "../worker/auth.ts";
import { createEmptyCard } from "ts-fsrs";
import { edit, media, rate, stats, today, undo } from "../worker/study.ts";
import worker from "../worker/index.ts";

const hash = value => createHash("sha256").update(value).digest("hex");
function post(data, cookie="") {
  return new Request(origin+"/auth", {
    method:"POST", headers:{ origin, cookie }, body:JSON.stringify(data),
  });
}

test("private API and app bundles require a session", async () => {
  const DB = database();
  DB.sql.exec("INSERT INTO owner VALUES(1,'a','a',0)");
  DB.sql.prepare("INSERT INTO sessions VALUES(?,?,?)").run(hash("expired"),"a",Date.now()-1);
  for (const path of ["/logout","/api/expressions","/api/dictionary","/api/create","/api/create/undo","/api/phone","/api/progress","/api/profile","/api/word","/api/events","/api/edit","/api/today","/api/rate","/api/undo","/api/stats","/api/words","/api/media","/assets/app.js","/dictionary-sw.js","/assets/offline/version.bin"]) {
    const response = await worker.fetch(new Request(origin+path, {method:"POST",headers:{origin}}),{DB});
    assert.equal(response.status,401);
    assert.match(response.headers.get("Cache-Control"), /no-store/);
    for (const method of ["GET","HEAD","POST"]) {
      const invalid = new Request(origin+path,{method,headers:{origin,cookie:"__Host-kotoba=expired"}});
      assert.equal((await worker.fetch(invalid,{DB})).status,401);
    }
    const foreign = new Request(origin+path,{method:"POST",headers:{origin:"https://example.org"}});
    assert.equal((await worker.fetch(foreign,{DB})).status,403);
  }
  const cross = new Request(origin+"/auth",{method:"POST",headers:{origin:"https://example.org"}});
  assert.equal((await worker.fetch(cross,{DB})).status,403);
  DB.sql.close();
});

test("the browser and home screen icons load without a session", async () => {
  const DB = database();
  const ASSETS = { fetch: async url => new Response(new URL(url).pathname) };
  for (const path of ["/favicon.ico", "/apple-touch-icon.png"]) {
    const response = await worker.fetch(new Request(origin + path), { DB, ASSETS });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), path);
    assert.equal(response.headers.get("Content-Type"), "image/png");
    assert.match(response.headers.get("Content-Security-Policy"), /img-src 'self' blob:/);
  }
  DB.sql.close();
});

test("only successful hashed files may stay in the browser cache", async () => {
  const DB = database();
  DB.sql.exec("INSERT INTO owner VALUES(1,'a','a',0)");
  DB.sql.prepare("INSERT INTO sessions VALUES(?,?,?)").run(hash("valid"),"a",Date.now()+60000);
  const cached = async (path, status = 200, cookie = "__Host-kotoba=valid") => (await worker.fetch(
    new Request(origin+path,{headers:{cookie}}), {DB,ASSETS:{fetch:async () => new Response("",{status})}},
  )).headers.get("Cache-Control");
  for (const path of ["/assets/r127.data-0123456789abcdef.js","/assets/lexicon-iuGgS2eY.js","/assets/index-D9i_gDDT.css"])
    assert.equal(await cached(path), "private, max-age=31536000, immutable");
  assert.equal(await cached("/assets/lexicon-iuGgS2eY.js",404), "private, no-store");
  assert.equal(await cached("/assets/lexicon-iuGgS2eY.js",200,""), "private, no-store");
  for (const path of ["/assets/dict/1.json","/assets/desktop-v1.json"]) assert.equal(await cached(path), "private, no-store");
  DB.sql.close();
});

test("a database failure is reported as temporary and logged, while a bad request is not", async t => {
  const logged = t.mock.method(console, "error", () => undefined);
  const request = () => new Request("https://fluffest.com/api/today", {
    method: "POST", headers: { Origin: "https://fluffest.com", Cookie: "__Host-kotoba=x" },
  });
  const failing = message => ({ DB: { prepare() { throw new Error(message); } } });
  assert.equal((await worker.fetch(request(), failing("D1_ERROR: D1 DB is overloaded."))).status, 503);
  assert.deepEqual(logged.mock.calls.map(call => call.arguments), [["Database error on /api/today: D1_ERROR: D1 DB is overloaded."]]);
  assert.equal((await worker.fetch(request(), failing("Unexpected input"))).status, 400);
  assert.equal(logged.mock.callCount(), 1);
});

test("enrollment needs a valid invitation and locks after ownership is claimed", async () => {
  const db = database();
  const setup = () => db.sql.prepare("INSERT OR REPLACE INTO invitation VALUES(1,?,?)");
  const invite = crypto.randomUUID();
  setup().run(hash(invite),Date.now()-1);
  assert.equal((await authenticate(post({invite}), db)).status,403);
  setup().run(hash(invite),Date.now()+60000);
  assert.equal((await authenticate(post({invite:"wrong"}), db)).status,403);
  assert.equal((await authenticate(post({check:invite}),db)).status,204);
  assert.equal(db.sql.prepare("SELECT count(*) n FROM challenges").get().n,0);
  const reply = await authenticate(post({invite}),db);
  const options = await reply.json();
  assert.equal(options.rp.id,"fluffest.com");
  assert.equal(options.authenticatorSelection.userVerification,"required");
  assert.match(reply.headers.get("Set-Cookie"),/Secure; HttpOnly; SameSite=Strict/);
  db.sql.exec("INSERT INTO owner VALUES(1,'a','a',0)");
  assert.equal((await authenticate(post({check:invite}),db)).status,403);
  assert.equal((await authenticate(post({invite}),db)).status,403);
  db.sql.close();
});

test("sign-out invalidates the server session", async () => {
  const db = database();
  db.sql.exec("INSERT INTO owner VALUES(1,'a','a',0)");
  const value = crypto.randomUUID();
  db.sql.prepare("INSERT INTO sessions VALUES(?,?,?)").run(hash(value),"a",Date.now()+60000);
  const request = post({}, "__Host-kotoba="+value);
  assert.ok(await session(request,db));
  await logout(request,db);
  assert.equal(await session(request,db),false);
  db.sql.close();
});

test("the signed-out page has no product identity", () => {
  const page = readFileSync("worker/login.html","utf8");
  assert.match(page, /<title>ログイン<\/title>/);
  for (const source of [page, readFileSync("worker/login.ts","utf8")])
    assert.doesNotMatch(source, /kotoba|ことば|japanese listening/i);
});

test("buffer the remaining cards and undo only the latest unchanged rating once", async () => {
  const db = database("0001_study","0003_fsrs","0005_lookup","0007_intelligence","0008_evidence","0009_language");
  addModel(db);
  const before = createEmptyCard(new Date(1000));
  for (const id of ["a","b","c","d","e","f","g","h"]) {
    db.sql.prepare("INSERT INTO cards(id,sentence,created_ms) VALUES(?,?,0)").run(id,id);
    db.sql.prepare("INSERT INTO schedules VALUES(?,'reading',0,1000,?,0)").run(id,JSON.stringify(before));
  }
  const view = async () => (await today(db)).json();
  const first = await view();
  assert.deepEqual([first.due,first.reviewed,first.wake],[8,0,null]);
  assert.deepEqual(first.upcoming.map(n => n.ja), ["b","c","d","e","f","g","h"]);
  const submit = (id,revision=0) => rate(db,post({id,revision,rating:3,elapsedMs:3500}));
  const a = await (await submit("a")).json();
  assert.equal(first.upcoming[0].id,a.next.id);
  assert.equal(first.upcoming[0].revision,a.next.revision);
  assert.deepEqual(first.upcoming[0].intervals,a.next.intervals);
  const b = await (await submit("b")).json();
  assert.equal((await undo(db,post(a))).status,409);
  assert.equal((await undo(db,post(b))).status,204);
  assert.equal((await undo(db,post(b))).status,409);
  assert.equal((await submit("b")).status,409);
  const restored = await view();
  assert.equal(restored.id,"b");
  assert.equal(restored.revision,2);
  assert.equal(restored.reviewed,1);
  const week = await (await stats(db)).json();
  assert.equal(week.length,7);
  assert.equal(week.at(-1).total,1);
  assert.equal(week.at(-1).again,0);
  assert.equal(week.at(-1).timed,1);
  assert.equal(week.at(-1).elapsed,3500);
  assert.equal(week.at(-1).watching,0);
  assert.equal(restored.due,7);
  const row = db.sql.prepare("SELECT * FROM schedules WHERE card_id='b'").get();
  assert.equal(row.due_ms,1000);
  assert.deepEqual(JSON.parse(row.state_json),JSON.parse(JSON.stringify(before)));
  const newer = await (await submit("b",2)).json();
  db.sql.exec("UPDATE schedules SET revision=revision+1 WHERE card_id='b'");
  assert.equal((await undo(db,post(newer))).status,409);
  assert.equal((await view()).reviewed,2);
  db.sql.close();
});

test("serve the compact image range and retain original media fallback", async () => {
  const db = database();
  db.sql.exec("INSERT INTO media VALUES ('image.jpg','original',10,100),('thumb/image.jpg.webp','compact',5,8),('a.mp3','audio',2,20)");
  const requests = [];
  const bucket = {get(key,{range}) { requests.push([key,range]); return {body:null}; }};
  assert.equal((await media(db,bucket,"image.jpg")).headers.get("Content-Type"),"image/webp");
  assert.equal((await media(db,bucket,"a.mp3")).headers.get("Content-Type"),"audio/mpeg");
  assert.deepEqual(requests,[["v1/compact",{offset:5,length:8}],["v1/audio",{offset:2,length:20}]]);
  db.sql.close();
});

test("edit note text without changing media or schedule and reject stale saves", async () => {
  const db = database("0001_study");
  db.sql.exec("INSERT INTO cards VALUES('a','一','旧','first','a.mp3','a.jpg',0)");
  db.sql.exec("INSERT INTO schedules VALUES('a','listening',7,999,'{}')");
  const before = { ja:"一",target:"旧",definition:"first" };
  const after = { ja:"二",target:"新",definition:"next" };
  const write = fields => edit(db,post({id:"a",before,after:fields}));
  assert.equal((await write({...after,ja:" "})).status,400);
  assert.equal((await write(after)).status,204);
  assert.equal((await write(before)).status,409);
  const row = db.sql.prepare("SELECT * FROM cards JOIN schedules ON id=card_id").get();
  assert.deepEqual([row.sentence,row.target,row.definition,row.audio_key,row.image_key,row.revision,row.due_ms],
    ["二","新","next","a.mp3","a.jpg",7,999]);
  db.sql.close();
});

test("rank due cards by risk while excluding future and suspended reviews", async () => {
  const db = database("0001_study","0003_fsrs","0005_lookup","0007_intelligence","0008_evidence","0009_language");
  addModel(db);
  const now = Date.now();
  function add(id,stability,overdue,suspended=0,state=2) {
    const due = now-overdue*86400000;
    const card = {...createEmptyCard(),state,stability,difficulty:5,reps:3,last_review:new Date(now-12*86400000)};
    db.sql.prepare("INSERT INTO cards(id,sentence,created_ms) VALUES(?,?,0)").run(id,id);
    db.sql.prepare("INSERT INTO schedules VALUES(?,'reading',0,?,?,?)").run(id,due,JSON.stringify(card),suspended);
  }
  add("strong",40,3);
  add("weak",4,1);
  add("tomorrow",1,-1);
  add("paused",1,5,1);
  const view = await (await today(db)).json();
  assert.equal(view.id,"weak");
  assert.equal(view.due,2);
  assert.equal(view.wake,now+86400000);
  add("learning",10,0,0,1);
  assert.equal((await (await today(db)).json()).id,"learning");
  db.sql.close();
});

test("Worker serves dictionary data through the authenticated asset binding only", async t => {
  const DB = database();
  t.after(() => DB.sql.close());
  DB.sql.exec("INSERT INTO owner VALUES(1,'a','a',0)");
  DB.sql.prepare("INSERT INTO sessions VALUES(?,?,?)").run(hash("valid"),"a",Date.now()+60000);
  const ASSETS = { fetch: () => Response.json({entries:[]}) };
  for (const path of ["/assets/heads/1.json","/assets/e001.data-example.js"]) {
    const url = origin + path;
    assert.equal((await worker.fetch(new Request(url),{DB,ASSETS})).status, 401);
    const response = await worker.fetch(new Request(url, {headers:{cookie:"__Host-kotoba=valid"}}), {DB,ASSETS});
    assert.equal(response.status,200);
    assert.match(response.headers.get("cache-control"), /private/);
  }
});
