import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { hostedStudy, studyFixture } from "../tools/dev/study.mjs";
import { sampleRows } from "../tools/dev/shared/database.mjs";
import { memoryD1 } from "../tools/dev/d1.mjs";
import { origin } from "../worker/auth.ts";
import worker from "../worker/index.ts";

globalThis.FILES = { "/preview.html": "preview sign-in", "/login.html": "passkey sign-in", "/index.html": "app" };
const address = "https://branch-kotoba.example.workers.dev";
const key = "synthetic-preview-key-".padEnd(64, "0");
const stored = value => ({ get: async () => value });

function preview(t, value = key) {
  const { DB, close } = studyFixture({ sample: true });
  t.after(close);
  const env = { DB, PREVIEW_KEY: stored(value), ASSETS: { fetch: async () => new Response("asset") } };
  return (path, { method = "POST", home = address, ...init } = {}) =>
    worker.fetch(new Request(home + path, { method, ...init }), env);
}

const form = value => ({ headers: { origin: address }, body: new URLSearchParams({ key: value }) });

test("a cloud agent uses a preview with the key in a header", async t => {
  const visit = preview(t);
  const headers = { Authorization: "Bearer " + key };
  assert.equal((await visit("/api/home", { headers })).status, 200);
  assert.equal(await (await visit("/", { method: "GET", headers })).text(), "app");
  assert.equal((await visit("/assets/app.js", { method: "GET", headers })).status, 200);
  assert.equal((await visit("/api/home", { headers: { ...headers, origin: "https://example.org" } })).status, 403);
  for (const Authorization of ["", "Bearer ", "Bearer wrong", "Bearer " + key + "0", "Basic " + key])
    assert.equal((await visit("/api/home", { headers: { Authorization } })).status, 401);
});

test("a browser exchanges the key for a cookie that works on one preview until it expires", async t => {
  const visit = preview(t);
  assert.equal(await (await visit("/", { method: "GET" })).text(), "preview sign-in");
  for (const path of ["/assets/app.js", "/dictionary-sw.js", "/login.js"]) assert.equal((await visit(path, { method: "GET" })).status, 401);
  assert.equal((await visit("/auth", form("wrong"))).status, 403);
  assert.equal((await visit("/auth", { ...form(key), headers: { origin: "https://example.org" } })).status, 401);
  const entered = await visit("/auth", form(key));
  assert.equal(entered.status, 303);
  const [cookie, ...flags] = entered.headers.get("Set-Cookie").split("; ");
  assert.deepEqual(flags, ["Path=/", "Secure", "HttpOnly", "SameSite=Lax", "Max-Age=604800"]);
  assert.ok(!cookie.includes(key));
  const headers = { origin: address, cookie };
  assert.equal((await visit("/api/home", { headers })).status, 200);
  assert.equal((await visit("/api/home", { headers: { cookie } })).status, 403);
  assert.equal((await visit("/api/home", { headers: { cookie, origin: "https://example.org" } })).status, 403);
  const home = "https://other-kotoba.example.workers.dev";
  assert.equal((await visit("/api/home", { home, headers: { origin: home, cookie } })).status, 401);
  const extended = cookie.replace(/=\d+/, "=" + (Date.now() + 9e9));
  assert.equal((await visit("/api/home", { headers: { origin: address, cookie: extended } })).status, 401);
  assert.equal((await preview(t, key.replace("synthetic", "different"))("/api/home", { headers })).status, 401);
  assert.match((await visit("/logout", { headers })).headers.get("Set-Cookie"), /^__Host-preview=; .*Max-Age=0$/);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 8 * 86400000 });
  assert.equal((await visit("/api/home", { headers })).status, 401);
});

test("a missing or short preview key keeps the preview closed", async t => {
  for (const value of [null, "", "short"]) {
    const visit = preview(t, value);
    assert.equal((await visit("/", { method: "GET" })).status, 403);
    assert.equal((await visit("/auth", form(value ?? ""))).status, 403);
    assert.equal((await visit("/api/home", { headers: { Authorization: "Bearer " + value } })).status, 403);
  }
});

test("production never accepts the preview key", async t => {
  const visit = preview(t);
  const headers = { Authorization: "Bearer " + key, origin };
  assert.equal((await visit("/api/home", { home: origin, headers })).status, 401);
  assert.equal(await (await visit("/", { home: origin, method: "GET", headers })).text(), "passkey sign-in");
  const { DB, close } = studyFixture({ sample: true });
  t.after(close);
  assert.equal((await worker.fetch(new Request(address + "/api/home", { method: "POST", headers }), { DB })).status, 404);
});

test("local development sends the key only to a Kotoba preview", async t => {
  for (const url of ["https://fluffest.com", "http://branch-kotoba.example.workers.dev", "https://branch-kotoba.example.workers.dev.example.org", "https://branch-other.example.workers.dev"])
    assert.throws(() => hostedStudy(url, key), /Preview address/);
  assert.throws(() => hostedStudy(address, ""), /KOTOBA_PREVIEW_KEY/);
  const visit = preview(t);
  t.mock.method(globalThis, "fetch", (url, init) => visit(url.slice(address.length), init));
  const response = await hostedStudy(address, key).handle(new Request("http://localhost/api/home", { method: "POST", headers: { cookie: "private" } }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).due, 2);
});

test("the preview sample deck loads into a migrated database without sign-in records", () => {
  const { sql } = memoryD1();
  for (const file of readdirSync("migrations").sort()) sql.exec(readFileSync("migrations/" + file, "utf8"));
  sql.exec(sampleRows().join(";"));
  assert.equal(sql.prepare("SELECT count(*) n FROM cards").get().n, 5);
  for (const table of ["owner", "sessions"]) assert.equal(sql.prepare(`SELECT count(*) n FROM ${table}`).get().n, 0);
  sql.close();
});
