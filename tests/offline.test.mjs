import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { runInNewContext } from "node:vm";
import { offlineWorker } from "../tools/offline-packs.mjs";
import { drainLookups } from "../src/lookup-queue.ts";

test("a failed sync retains original lookup IDs, including events arriving during the upload", async () => {
  const first = { id: "a", kind: "dictionarySearch", query: "雨", at: 42 };
  const next = { id: "b", kind: "dictionaryOpen", at: 55 };
  const pending = new Map([[first.id, first]]);
  const read = async () => [...pending.values()];
  const remove = async batch => batch.forEach(row => pending.delete(row.id));
  await assert.rejects(drainLookups(read, async () => { throw new Error("offline"); }, remove), /offline/);
  assert.deepEqual(await read(), [first]);
  const sent = [];
  const changed = await drainLookups(read, async batch => {
    sent.push(...batch);
    if (batch.includes(first)) pending.set(next.id, next);
  }, remove);
  assert.equal(changed, true);
  assert.deepEqual(sent, [first, next]);
  assert.equal(pending.size, 0);
});

test("offline install caches dictionary assets, repairs a missing pack and never replays private requests", async t => {
  const root = mkdtempSync(join(tmpdir(), "offline-dictionary-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "heads"));
  writeFileSync(join(root, "heads/10.json"), '{"entries":["雨"]}');
  writeFileSync(join(root, "e012.data-abcd.js"), 'export default "rain"');
  writeFileSync(join(root, "index-abcd.js"), "start()");
  writeFileSync(join(root, "desktop-v1.json"), "{}");
  const script = await offlineWorker(root, '<html lang="ja">辞書</html>');
  const origin = "https://example.org";
  const handlers = {};
  const saved = new Map();
  const downloads = [];
  let connected = true;
  const self = {
    location: { origin },
    clients: { matchAll: async () => [], claim: async () => {} },
    skipWaiting: async () => {},
    addEventListener: (name, listener) => { handlers[name] = listener; },
  };
  const caches = {
    open: async key => {
      if (!saved.has(key)) saved.set(key, new Map());
      const data = saved.get(key);
      return {
        keys: async () => [...data.keys()].map(path => new Request(origin + path)),
        put: async (path, response) => data.set(path, response),
      };
    },
    keys: async () => [...saved.keys()],
    match: async (req, { cacheName }) => saved.get(cacheName)?.get(new URL(req.url).pathname)?.clone(),
  };
  const fetch = async request => {
    if (!connected) throw new Error("offline");
    if (typeof request !== "string") return new Response("login", { status: 401 });
    downloads.push(request);
    return new Response(readFileSync(join(root, request.slice("/assets/".length))));
  };
  runInNewContext(script, { self, URL, caches, Response, DecompressionStream, fetch });
  function dispatch(name, args = {}) {
    let result;
    const hold = promise => { result = promise; };
    handlers[name]({ ...args, waitUntil: hold, respondWith: hold });
    return result;
  }
  const get = (path, mode = "cors", method = "GET") =>
    dispatch("fetch", { request: { url: origin + path, method, mode } });
  await dispatch("install");
  await dispatch("activate");
  assert.equal(downloads.length, 2);
  await dispatch("message", { data: "check-dictionary" });
  assert.equal(downloads.length, 2);
  for (const cache of saved.values()) cache.delete("/assets/heads/10.json");
  await dispatch("message", { data: "check-dictionary" });
  assert.equal(downloads.length, 3);
  assert.equal((await get("/words", "navigate")).status, 401);
  connected = false;
  assert.match(await (await get("/", "navigate")).text(), /data-offline/);
  assert.deepEqual(await (await get("/assets/heads/10.json")).json(), { entries: ["雨"] });
  assert.match((await get("/assets/e012.data-abcd.js")).headers.get("content-type"), /javascript/);
  assert.equal(get("/api/today", "cors", "POST"), undefined);
  assert.equal(get("/api/events", "cors", "POST"), undefined);
  assert.equal(get("/assets/desktop-v1.json"), undefined);
  assert.equal(get("/api/dictionary"), undefined);
});
