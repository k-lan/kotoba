import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { previewStorage } from "../tools/dev/remote.mjs";
import { chooseLibrary, hostedStudy, studyFixture } from "../tools/dev/study.mjs";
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
  assert.equal((await visit("/api/today", { headers })).status, 200);
  assert.equal(await (await visit("/", { method: "GET", headers })).text(), "app");
  assert.equal((await visit("/assets/app.js", { method: "GET", headers })).status, 200);
  assert.equal((await visit("/api/today", { headers: { ...headers, origin: "https://example.org" } })).status, 403);
  for (const Authorization of ["", "Bearer ", "Bearer wrong", "Bearer " + key + "0", "Basic " + key])
    assert.equal((await visit("/api/today", { headers: { Authorization } })).status, 401);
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
  assert.equal((await visit("/api/today", { headers })).status, 200);
  assert.equal((await visit("/api/today", { headers: { cookie } })).status, 403);
  assert.equal((await visit("/api/today", { headers: { cookie, origin: "https://example.org" } })).status, 403);
  const home = "https://other-kotoba.example.workers.dev";
  assert.equal((await visit("/api/today", { home, headers: { origin: home, cookie } })).status, 401);
  const extended = cookie.replace(/=\d+/, "=" + (Date.now() + 9e9));
  assert.equal((await visit("/api/today", { headers: { origin: address, cookie: extended } })).status, 401);
  assert.equal((await preview(t, key.replace("synthetic", "different"))("/api/today", { headers })).status, 401);
  assert.match((await visit("/logout", { headers })).headers.get("Set-Cookie"), /^__Host-preview=; .*Max-Age=0$/);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 8 * 86400000 });
  assert.equal((await visit("/api/today", { headers })).status, 401);
});

test("a missing or short preview key keeps the preview closed", async t => {
  for (const value of [null, "", "short"]) {
    const visit = preview(t, value);
    assert.equal((await visit("/", { method: "GET" })).status, 403);
    assert.equal((await visit("/auth", form(value ?? ""))).status, 403);
    assert.equal((await visit("/api/today", { headers: { Authorization: "Bearer " + value } })).status, 403);
  }
});

test("production never accepts the preview key", async t => {
  const visit = preview(t);
  const headers = { Authorization: "Bearer " + key, origin };
  assert.equal((await visit("/api/today", { home: origin, headers })).status, 401);
  assert.equal(await (await visit("/", { home: origin, method: "GET", headers })).text(), "passkey sign-in");
  const { DB, close } = studyFixture({ sample: true });
  t.after(close);
  assert.equal((await worker.fetch(new Request(address + "/api/today", { method: "POST", headers }), { DB })).status, 404);
});

function hosted(t, value = key) {
  const store = studyFixture({ sample: true });
  t.after(store.close);
  const env = { DB: store.DB, MEDIA: store.MEDIA, PREVIEW_KEY: stored(value) };
  const sent = [];
  t.mock.method(globalThis, "fetch", (url, init) => {
    sent.push(url);
    return worker.fetch(new Request(url, init), env);
  });
  return { store, sent };
}

const post = (path, body) => new Request("http://localhost:5173" + path, { method: "POST", headers: { origin: "http://localhost:5173" }, body });
const away = { mode: "development", modelConfig: {}, cloudflare: () => false, address, key };

test("local server code reads and writes preview cards and media through the preview", async t => {
  const { store, sent } = hosted(t);
  const study = await hostedStudy(address, key);
  assert.equal((await (await study.handle(post("/api/today"))).json()).due, 2);
  const form = new FormData();
  form.set("ja", "共有の例文。");
  const request = post("/api/create", form);
  request.headers.set("Content-Length", (await request.clone().arrayBuffer()).byteLength);
  assert.equal((await (await study.handle(request)).json()).added, true);
  assert.equal(store.DB.sql.prepare("SELECT count(*) n FROM cards WHERE sentence='共有の例文。'").get().n, 1);
  assert.ok(sent.every(url => url.startsWith(address + "/preview/data")));

  const { DB, MEDIA } = previewStorage(address, key);
  assert.equal(await DB.prepare("SELECT 1 one WHERE 0").first(), null);
  assert.equal(await DB.prepare("SELECT ? one").bind("値").first("one"), "値");
  await assert.rejects(DB.batch([DB.prepare("DELETE FROM lookup_details"), DB.prepare("SELECT * FROM missing")]), /400/);
  assert.equal(await DB.prepare("SELECT count(*) n FROM lookup_details").first("n"), 2);
  await MEDIA.put("v1/a", new Uint8Array([1, 2, 3, 4]));
  const { body } = await MEDIA.get("v1/a", { range: { offset: 1, length: 2 } });
  assert.deepEqual([...new Uint8Array(await new Response(body).arrayBuffer())], [2, 3]);
  await MEDIA.delete("v1/a");
  assert.equal(await MEDIA.get("v1/a", { range: { offset: 0, length: 1 } }), null);
});

test("local development picks preview data when it has access and the sample deck otherwise", async t => {
  const { sent } = hosted(t);
  const direct = async () => ({ close() {} });
  const pick = async options => {
    const choice = await chooseLibrary({ ...away, ...options });
    choice.data.close();
    return choice;
  };
  assert.equal((await pick({ cloudflare: () => true, direct })).shared, true);
  assert.equal(sent.length, 0);
  for (const mode of ["sample", "mine"]) assert.equal((await pick({ mode })).shared, false);
  assert.equal((await pick({ address: "" })).shared, false);
  assert.equal(sent.length, 0);
  for (const wrong of ["https://fluffest.com", "http://dev-kotoba.example.workers.dev", "https://dev-kotoba.example.workers.dev.example.org", "https://dev-other.example.workers.dev"])
    assert.equal((await pick({ address: wrong })).shared, false);
  assert.equal(sent.length, 0);
  assert.equal((await pick({ key: undefined })).shared, false);
  assert.match((await pick({ key: "wrong" })).label, /sample deck.*401/);
  assert.equal((await pick({ cloudflare: () => true, direct: async () => { throw new Error("offline"); } })).shared, false);
});

test("raw preview data needs the key in a header and never exists in production", async t => {
  const visit = preview(t);
  const body = JSON.stringify([{ sql: "SELECT 1 one", args: [] }]);
  const headers = { Authorization: "Bearer " + key };
  assert.deepEqual((await (await visit("/preview/data", { headers, body })).json())[0].results, [{ one: 1 }]);
  const cookie = (await visit("/auth", form(key))).headers.get("Set-Cookie").split(";")[0];
  assert.equal((await visit("/preview/data", { headers: { cookie }, body })).status, 403);
  assert.notEqual((await visit("/preview/data", { headers: { cookie, origin: address }, body })).status, 200);
  assert.equal((await visit("/preview/data", { home: origin, headers: { ...headers, origin }, body })).status, 401);
  assert.equal((await visit("/preview/data", { home: origin, headers, body })).status, 403);
});

test("the preview sample deck loads into a migrated database without sign-in records", () => {
  const { sql } = memoryD1();
  for (const file of readdirSync("migrations").sort()) sql.exec(readFileSync("migrations/" + file, "utf8"));
  sql.exec(sampleRows().join(";"));
  assert.equal(sql.prepare("SELECT count(*) n FROM cards").get().n, 5);
  for (const table of ["owner", "sessions"]) assert.equal(sql.prepare(`SELECT count(*) n FROM ${table}`).get().n, 0);
  sql.close();
});
