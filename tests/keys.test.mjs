import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readKey } from "../worker/keys.ts";
import { speak } from "../worker/speak.ts";
import { exampleSentence } from "../worker/translate.ts";
import samples from "../tools/samples/worker.mjs";
import { studyFixture } from "../tools/dev/study.mjs";
import { api } from "../src/contracts.ts";
import { origin } from "../worker/auth.ts";

const config = { AZURE_SPEECH_REGION: "westus2", AZURE_SPEECH_KEY: "synthetic" };

test("read a stored key and report an unavailable one by name only", async t => {
  const log = t.mock.method(console, "error", () => {});
  assert.equal(await readKey({ AZURE_KEY: { get: async () => "synthetic" } }, "AZURE_KEY"), "synthetic");
  assert.equal(await readKey({}, "AZURE_KEY"), undefined);
  assert.equal(await readKey({ GEMINI_KEY: { get: async () => { throw new Error("private detail"); } } }, "GEMINI_KEY"), undefined);
  assert.deepEqual(log.mock.calls.map(call => call.arguments), [["Secrets Store could not read GEMINI_KEY"]]);
});

test("saved expressions still load when the store is unavailable", async t => {
  t.mock.method(console, "error", () => {});
  const app = studyFixture({ modelConfig: { ANTHROPIC_KEY: { get: async () => { throw new Error(); } } } });
  t.after(app.close);
  const response = await app.handle(new Request(origin + api.expressions, {
    method: "POST", headers: { origin }, body: '{"action":"list"}',
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);
});

test("speech accepts only short text and randomizes between the chosen voices", async t => {
  let call;
  const send = async (url, options) => { call = { url, options }; return new Response("audio"); };
  assert.equal(new TextDecoder().decode((await speak(config, "猫 & <犬>", send)).audio), "audio");
  assert.equal(call.url, "https://westus2.tts.speech.microsoft.com/cognitiveservices/v1");
  assert.equal(call.options.headers["Ocp-Apim-Subscription-Key"], "synthetic");
  assert.match(call.options.body, /猫 &amp; &lt;犬&gt;/);
  const random = t.mock.method(Math, "random");
  for (const [value, voice] of [[0, "Keita"], [0.34, "Daichi"], [0.999, "Naoki"]]) {
    random.mock.mockImplementation(() => value);
    assert.equal((await speak(config, "猫", send)).voice, "ja-JP-" + voice + "Neural");
    assert.ok(call.options.body.includes('<voice name="ja-JP-' + voice + 'Neural">'));
  }
  for (const text of ["", "あ".repeat(121), null]) await assert.rejects(speak(config, text, assert.fail));
  await assert.rejects(speak({}, "猫", assert.fail), /not configured/);
  await assert.rejects(speak({ ...config, AZURE_SPEECH_REGION: "evil.test/" }, "猫", assert.fail), /not configured/);
  await assert.rejects(speak(config, "猫", async () => new Response("detail", { status: 401 })), /^Error: Speech request failed \(401\)$/);
});

test("sentence requests reject oversized input before calling Claude", async () => {
  for (const input of [{ word: "", reading: "ねこ", avoid: [] }, { word: "猫", reading: "ね".repeat(41), avoid: [] },
    { word: "猫", reading: "ねこ", avoid: Array(41).fill("犬") }])
    await assert.rejects(exampleSentence({}, input), /Invalid word/);
});

test("the local helper refuses web pages and other hosts", async () => {
  const env = { SAMPLES: { speak: async () => "audio", write: async () => ({ ja: "猫だ。", en: "It's a cat." }) } };
  const send = (url, headers, body = '{"word":"猫","reading":"ねこ"}') =>
    samples.fetch(new Request(url, { method: "POST", headers, body }), env);
  const json = { "Content-Type": "application/json" };
  assert.equal((await send("http://localhost:8787/", json)).status, 200);
  assert.equal((await send("http://localhost:8787/", json, '{"text":"猫"}')).headers.get("Content-Type"), "audio/mpeg");
  assert.equal((await send("http://localhost:8787/", { ...json, Origin: "https://example.com" })).status, 403);
  assert.equal((await send("http://example.com/", json)).status, 403);
  assert.equal((await send("http://localhost:8787/", { "Content-Type": "text/plain" })).status, 405);
});

test("the sample methods have no public route", () => {
  assert.doesNotMatch(readFileSync("worker/index.ts", "utf8"), /speak|exampleSentence|Samples/);
  assert.match(readFileSync("tools/samples/cloudflare.config.ts", "utf8"), /workersDev: false/);
});

test("subtitle word checks read the Gemini key from the store", async t => {
  t.mock.method(console, "error", () => {});
  const question = { kind: "word", before: "そこで式を", target: "行った", after: "。", options: ["行く", "行う"] };
  const ask = async binding => {
    const app = studyFixture({ modelConfig: binding ? { GEMINI_KEY: binding } : {} });
    t.after(app.close);
    return app.handle(new Request(origin + api.wordSenses, { method: "POST", headers: { origin }, body: JSON.stringify([question]) }));
  };
  const send = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ answers: { q0: { type: "choice", choice: "b", confidence: 0.95 } } }));
  const response = await ask({ get: async () => "synthetic" });
  assert.deepEqual(await response.json(), [1]);
  assert.equal(send.mock.calls[0].arguments[1].headers["x-goog-api-key"], "synthetic");
  assert.equal((await ask()).status, 503);
  assert.equal((await ask({ get: async () => { throw new Error(); } })).status, 503);
  assert.equal(send.mock.callCount(), 1);
});
