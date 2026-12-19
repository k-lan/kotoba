import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { origin, authenticate, session, logout } from "../worker/auth.ts";
import worker from "../worker/index.ts";

const hash = value => createHash("sha256").update(value).digest("hex");
function database() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync("migrations/0004_host.sql", "utf8"));
  return {
    sql,
    prepare(query) {
      const statement = sql.prepare(query);
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        first() { return statement.get(...args); },
        run() { return {meta:statement.run(...args)}; },
      };
    },
    batch(statements) { return statements.map(s => s.run()); },
  };
}

function post(data, cookie="") {
  return new Request(origin+"/auth", {
    method:"POST", headers:{ origin, cookie }, body:JSON.stringify(data),
  });
}

test("private API and app bundles require a session", async () => {
  const DB = database();
  for (const path of ["/api/today","/api/rate","/api/words","/api/media","/assets/app.js"]) {
    const response = await worker.fetch(new Request(origin+path, {method:"POST",headers:{origin}}),{DB});
    assert.equal(response.status,401);
    assert.match(response.headers.get("Cache-Control"), /no-store/);
  }
  const cross = new Request(origin+"/auth",{method:"POST",headers:{origin:"https://example.org"}});
  assert.equal((await worker.fetch(cross,{DB})).status,403);
  DB.sql.close();
});

test("enrollment needs a valid invitation and locks after ownership is claimed", async () => {
  const db = database();
  const setup = () => db.sql.prepare("INSERT OR REPLACE INTO invitation VALUES(1,?,?)");
  const invite = crypto.randomUUID();
  setup().run(hash(invite),Date.now()-1);
  assert.equal((await authenticate(post({invite}), db)).status,403);
  setup().run(hash(invite),Date.now()+60000);
  assert.equal((await authenticate(post({invite:"wrong"}), db)).status,403);
  const reply = await authenticate(post({invite}),db);
  const options = await reply.json();
  assert.equal(options.rp.id,"fluffest.com");
  assert.equal(options.authenticatorSelection.userVerification,"required");
  assert.match(reply.headers.get("Set-Cookie"),/Secure; HttpOnly; SameSite=Strict/);
  db.sql.exec("INSERT INTO owner VALUES(1,'a','a',0)");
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
