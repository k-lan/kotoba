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

test("speech accepts only short text and acts it with a random voice for the speaker", async t => {
  let call;
  const clip = (mimeType, data) => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType, data } }] } }] });
  const send = async (url, options) => { call = { url, options, body: JSON.parse(options.body) }; return Response.json(clip("audio/wav", btoa("audio"))); };
  const part = { text: "猫だ。", speaker: "woman", delivery: "whispering" };
  assert.equal(new TextDecoder().decode((await speak("synthetic", part, send)).audio), "audio");
  assert.equal(call.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent");
  assert.equal(call.options.headers["x-goog-api-key"], "synthetic");
  assert.equal(call.options.redirect, "manual");
  assert.equal(call.body.contents[0].parts[0].text, "猫だ。");
  assert.match(call.body.contents[0].parts[0].speech_metadata.style, /^whispering\. /);
  const random = t.mock.method(Math, "random");
  for (const [value, speaker, voice] of [[0, "woman", "Zephyr"], [0.999, "woman", "Sulafat"], [0, "man", "Puck"], [0.999, "man", "Sadaltager"]]) {
    random.mock.mockImplementation(() => value);
    assert.equal((await speak("synthetic", { ...part, speaker }, send)).voice, voice);
    assert.equal(call.body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, voice);
  }
  for (const text of ["", "あ".repeat(121), null]) await assert.rejects(speak("synthetic", { ...part, text }, assert.fail));
  await assert.rejects(speak(undefined, part, assert.fail), /not configured/);
  await assert.rejects(speak("synthetic", part, async () => new Response("detail", { status: 401 })), /^Error: Speech request failed \(401\)$/);
  await assert.rejects(speak("synthetic", part, async () => Response.json({ candidates: [] })));
  await assert.rejects(speak("synthetic", part, async () => Response.json(clip("text/plain", btoa("audio")))));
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
  assert.equal((await send("http://localhost:8787/", json, '{"text":"猫"}')).headers.get("Content-Type"), "audio/wav");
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
