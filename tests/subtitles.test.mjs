import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { groupWords, writeLines } from "../tools/mining/group.mjs";
import { transcribe } from "../worker/subtitles.ts";
import { azureWords } from "../tools/mining/speech.mjs";
import { subtitleService } from "../tools/desktop/subtitles.mjs";
import { desktopService } from "../tools/desktop/service.mjs";

const id = "sample_A-12";
const request = { id, duration: 18, action: "load" };
const words = [
  ["昨日さ、", 0, 0.68], ["友達と", 0.98, 1.64], ["映画見に", 1.64, 2.32], ["行ったんだよね。", 2.32, 3.34],
  ["そしたら、", 3.56, 4.2], ["めちゃくちゃ混んでて、", 4.42, 5.72], ["結局入れなかったんだよ。", 6, 7.88],
  ["え、", 8.06, 8.2], ["本当に？", 8.44, 9.08], ["うん、", 9.36, 9.56],
  ["次は予約しようって", 9.9, 11.4], ["言ってたんだけど、", 11.4, 12.54], ["もう売り切れてたの。", 12.72, 13.98],
].map(([text, start, end]) => ({ text, start, end }));

test("local grouping keeps short answers, dependent clauses and natural pauses", () => {
  const cues = groupWords(words, 14.15);
  assert.deepEqual(cues.map(c => c.text), [
    "昨日さ、友達と映画見に行ったんだよね。", "そしたら、めちゃくちゃ混んでて、結局入れなかったんだよ。",
    "え、本当に？", "うん、", "次は予約しようって言ってたんだけど、もう売り切れてたの。",
  ]);
  assert.ok(cues[0].start === 0 && cues.at(-1).end <= 14.15);
  for (const [i, cue] of cues.entries()) {
    assert.ok(cue.start < cue.end && cue.start >= (cues[i - 1]?.end ?? 0));
    assert.ok(words.some(w => w.start >= cue.start && w.end <= cue.end));
  }
});

test("punctuation prefixed to a timed number ends the preceding sentence even on cache hits", () => {
  const timed = [
    { text: "明日は休みです", start: 0, end: 1.4 },
    { text: "。3", start: 1.9, end: 2.1 },
    { text: "日後に会おう。", start: 2.1, end: 3.5 },
  ];
  const cues = groupWords(timed, 4);
  assert.deepEqual(cues.map(c => c.text), ["明日は休みです。", "3日後に会おう。"]);
  assert.ok(cues[0].end < 1.9 && cues[1].start <= 1.9);
  assert.equal(timed[1].text, "。3");
  assert.deepEqual(groupWords(timed, 4, [[0], [1, 2]]), cues);
});

test("hesitations do not strand a verb or a particle, and long sentences split at a comma", () => {
  const timed = [
    ["会えると", 0, 1], ["思います。", 1.72, 2.4],
    ["明日", 3, 3.4], ["の、", 4.43, 4.8], ["予定です。", 6.6, 7.4],
    ["先週駅前でとても安い果物を買ったんです", 8, 11], ["けど、", 11, 11.4],
    ["もう全部食べてしまったので", 11.4, 14.5], ["明日また買いに行こうと思っています。", 14.5, 17],
  ].map(([text, start, end]) => ({ text, start, end }));
  const cues = groupWords(timed, 18);
  assert.deepEqual(cues.map(c => c.text), [
    "会えると思います。", "明日の、", "予定です。",
    "先週駅前でとても安い果物を買ったんですけど、", "もう全部食べてしまったので明日また買いに行こうと思っています。",
  ]);
});

test("speaker changes, overlapping speech, pauses, quotations and malformed times", () => {
  const line = [
    { text: "「本当？", start: 1, end: 2, speaker: 1 },
    { text: "」って", start: 2, end: 2.5, speaker: 1 },
    { text: "聞いた", start: 2.5, end: 3.2, speaker: 1 },
    { text: "そうだよ", start: 3.1, end: 4, speaker: 2 },
    { text: "あのさ", start: 6, end: 7, speaker: 2 },
  ];
  const cues = groupWords(line, 7);
  assert.deepEqual(cues.map(c => c.text), ["「本当？」って聞いた", "そうだよ", "あのさ"]);
  assert.ok(cues[0].end >= 3.2 && cues[1].start <= 3.1);
  for (const start of [NaN, -1, 1.5, 10])
    assert.throws(() => groupWords([...line, { start, end: 9, text: "失敗" }], 10));
});

test("local grouping keeps every word of a long unpunctuated monologue", () => {
  const many = Array.from({ length: 666 }, (_, i) => ({
    text: ["何度も", "考えた", "んだけど、", "まだ", "わからない"][i % 5],
    start: i * 0.4, end: i * 0.4 + 0.35,
  }));
  const cues = groupWords(many, 270);
  assert.equal(cues.map(c => c.text).join(""), many.map(w => w.text).join(""));
  assert.ok(cues.every(c => c.end - c.start < 10.3 && c.text.length <= 60));
});

test("Azure requests verbatim Japanese with speakers and word timings and restores matching punctuation", async t => {
  globalThis.FixedLengthStream = class extends TransformStream {
    constructor(size) {
      let sent = 0;
      super({
        transform(chunk, controller) { sent += chunk.length; controller.enqueue(chunk); },
        flush() { assert.equal(sent, size); },
      });
    }
  };
  t.after(() => { delete globalThis.FixedLengthStream; });
  const req = new Request("https://fluffest.com/api/speech", {
    method: "POST", headers: { "Content-Type": "audio/ogg", "Content-Length": "4" }, body: "OggS",
  });
  const result = await transcribe({ AZURE_SPEECH_REGION: "westus", AZURE_SPEECH_KEY: "synthetic" }, req,
    async (url, { body, headers, redirect }) => {
      assert.equal(new URL(url).host, "westus.api.cognitive.microsoft.com");
      assert.equal(redirect, "manual");
      assert.equal(headers["Ocp-Apim-Subscription-Key"], "synthetic");
      const data = await new Response(body, { headers }).formData();
      assert.equal(await data.get("audio").text(), "OggS");
      const { enhancedMode, diarization } = JSON.parse(data.get("definition"));
      assert.equal(enhancedMode.model, "MAI-Transcribe-2.5");
      assert.equal(diarization.enabled, true);
      assert.deepEqual(enhancedMode.modelOptions, { timestamps: "word", transcribeStyle: "verbatim" });
      return Response.json({ phrases: [{ speaker: 1, text: "え、何？", words: [
        { text: "え", offsetMilliseconds: 250, durationMilliseconds: 250 },
        { text: "何", offsetMilliseconds: 600, durationMilliseconds: 400 },
      ] }] });
    });
  assert.equal(result.headers.has("Ocp-Apim-Subscription-Key"), false);
  assert.deepEqual(azureWords(await result.json()), [{ text: "え、", start: 0.25, end: 0.5, speaker: 1 }, { text: "何？", start: 0.6, end: 1, speaker: 1 }]);
  assert.throws(() => azureWords({ phrases: [{ text: "だめ" }] }));
});

const replies = [
  "A: 昨日さ、友達と映画見に行ったんだよね。", "A: そしたら、めちゃくちゃ混んでて、結局入れなかったんだよ。",
  "A: え、本当に？", "A: うん、", "A: 次は予約しようって言ってたんだけど、もう売り切れてたの。",
];

async function fixture(t, overrides = {}) {
  const cache = await mkdtemp(join(tmpdir(), "synthetic-cues-"));
  t.after(() => rm(cache, { recursive: true, force: true }));
  const calls = [];
  const service = subtitleService({
    available: async () => true, cache, extract: async () => { calls.push("audio"); return { audio: Buffer.alloc(1) }; },
    recognize: async () => { calls.push("speech"); return words; },
    parse: reply => reply,
    suggest: async () => { calls.push("group"); return replies; },
    ...overrides,
  });
  return { ...service, calls, cache };
}

test("cache avoids duplicate uploads and explicit refresh transcribes again", async t => {
  const app = await fixture(t);
  const original = await app.request(request);
  assert.equal(original.cues.length, 5);
  assert.deepEqual(await app.request(request), original);
  assert.deepEqual(app.calls, ["audio", "speech", "group"]);
  assert.deepEqual(await app.request({ ...request, action: "refresh" }), original);
  assert.equal(app.calls.length, 6);
});

test("the price is known before generating and never starts a paid request", async t => {
  const app = await fixture(t);
  const ask = { ...request, action: "price" };
  assert.deepEqual(await app.request({ ...ask, duration: 1800 }), { load: "約 $0.28", refresh: "約 $0.28", regroup: "約 $0.23" });
  assert.ok((await app.request({ ...ask, duration: 7200 })).error);
  assert.deepEqual(app.calls, []);
  await app.request(request);
  assert.equal((await app.request(ask)).load, "");
  assert.deepEqual(app.calls, ["audio", "speech", "group"]);
});

test("incomplete subtitles reopen locally until an explicit grouping retry succeeds", async t => {
  let attempt = 0;
  const app = await fixture(t, { suggest: async () => { if (++attempt < 3) throw new Error("HTTP 503"); return replies; } });
  const fallback = await app.request(request);
  assert.equal(fallback.localGrouping, true);
  assert.deepEqual(await app.request(request), fallback);
  assert.equal(attempt, 1);
  const retry = { ...request, action: "regroup" };
  assert.deepEqual(await app.request(retry), fallback);
  assert.deepEqual(await app.request(request), fallback);
  assert.equal(attempt, 2);
  const grouped = await app.request(retry);
  assert.ok(grouped.cues);
  assert.equal(grouped.localGrouping, undefined);
  assert.deepEqual(await app.request(request), grouped);
  assert.deepEqual(await app.request(retry), grouped);
  assert.equal(attempt, 3);
  assert.deepEqual(app.calls, ["audio", "speech"]);
});

test("grouping retry never starts a transcription when the cache is missing or mismatched", async t => {
  const app = await fixture(t);
  const retry = { ...request, action: "regroup" };
  assert.match((await app.request(retry)).error, /文字起こし/);
  assert.deepEqual(app.calls, []);
  await app.request(request);
  assert.match((await app.request({ ...retry, duration: 30 })).error, /文字起こし/);
  assert.deepEqual(app.calls, ["audio", "speech", "group"]);
});

test("cancelling grouping leaves the saved words available without another request", async t => {
  const ready = Promise.withResolvers();
  let attempts = 0;
  const app = await fixture(t, { suggest: async (section, signal) => {
    if (++attempts > 1) return replies;
    ready.resolve();
    await new Promise(resolve => signal.addEventListener("abort", resolve));
    signal.throwIfAborted();
  } });
  const pending = app.request(request);
  await ready.promise;
  await app.request({ id, action: "cancel" });
  assert.match((await pending).error, /中止/);
  const saved = await app.request(request);
  assert.equal(saved.localGrouping, true);
  assert.equal(saved.cues.map(c => c.text).join(""), words.map(w => w.text).join(""));
  assert.equal(attempts, 1);
  assert.deepEqual(app.calls, ["audio", "speech"]);
});

test("cancellation and leaving the page stop work, with no new requests from untrusted frames", async t => {
  for (const action of ["cancel", "leave"]) {
    const ready = Promise.withResolvers();
    const app = await fixture(t, { extract: async (id, root, duration, signal) => {
      ready.resolve();
      await new Promise(resolve => signal.addEventListener("abort", resolve));
    } });
    const pending = app.request(request);
    await ready.promise;
    assert.ok((await app.request(request)).error);
    if (action === "leave") app.leave("example_123");
    else await app.request({ id, action });
    assert.match((await pending).error, /中止/);
    assert.deepEqual(app.calls, []);
  }
  const app = desktopService({ speech: { extract: assert.fail } });
  for (const url of ["https://www.youtube.com/watch?v=example_123", "https://accounts.google.com/watch?v=" + id])
    assert.ok((await app.fromYoutube(url, { ...request, kind: "subtitles" })).error);
});

test("two Macs send audio and the transcript to the same authenticated service without a provider credential", async t => {
  let uploads = 0;
  const root = await mkdtemp(join(tmpdir(), "synthetic-macs-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const mac of ["one", "two"]) {
    const service = desktopService({
      speech: {
        cache: join(root, mac),
        extract: async (videoId) => {
          assert.equal(videoId, id);
          return { audio: Buffer.from("OggS") };
        },
      },
      async api(req) {
        assert.equal(req.headers.has("Ocp-Apim-Subscription-Key"), false);
        if (req.url === "kotoba://library/api/speech?ready") return new Response(null, { status: 204 });
        if (req.url === "kotoba://library/api/speech") {
          assert.equal(req.headers.get("content-type"), "audio/ogg");
          assert.equal(await req.text(), "OggS");
          uploads++;
          return Response.json({ phrases: [{ text: "今行くよ。", words: [
            { text: "今", offsetMilliseconds: 400, durationMilliseconds: 220 },
            { text: "行くよ", offsetMilliseconds: 620, durationMilliseconds: 390 },
          ] }] });
        }
        assert.equal(req.url, "kotoba://library/api/subtitle-lines");
        assert.deepEqual(await req.json(), { before: "", transcript: "A: 今行くよ。", after: "" });
        return Response.json(["A: 今行くよ。"]);
      },
    });
    for (let i = 0; i < 2; i++) {
      const result = await service.fromYoutube("https://www.youtube.com/watch?v=" + id, { ...request, kind: "subtitles" });
      assert.equal(result.cues[0].text, "今行くよ。");
      assert.equal(result.localGrouping, undefined);
    }
  }
  assert.equal(uploads, 2);
});

test("missing configuration, rejected audio and a bad region never start a paid request", async t => {
  const app = await fixture(t, { available: async () => false, extract: assert.fail });
  assert.ok((await app.request(request)).error);
  assert.deepEqual(app.calls, []);
  for (const [region, length, status] of [["bad/url", "4", 503], ["westus", "64000001", 413]]) {
    const req = new Request("https://fluffest.com/api/speech", {
      method: "POST", headers: { "Content-Type": "audio/ogg", "Content-Length": length }, body: "OggS",
    });
    const result = await transcribe({ AZURE_SPEECH_KEY: "synthetic", AZURE_SPEECH_REGION: region }, req, assert.fail);
    assert.equal(result.status, status);
  }
});

test("Azure character timestamps keep untimed punctuation and opening quotes with the right speaker", () => {
  const phrase = (speaker, start, text) => ({
    text, speaker,
    words: [...text].map((c, i) => ({
      text: c, offsetMilliseconds: start + i * 120, durationMilliseconds: /\p{P}/u.test(c) ? 0 : 120,
    })),
  });
  const timeline = azureWords({ phrases: [
    phrase(1, 0, "え？"), phrase(2, 350, "「無理？」って聞いた。"),
  ] });
  assert.equal(timeline[0].text, "え？");
  assert.equal(timeline[1].text, "「無");
  assert.deepEqual(groupWords(timeline, 3).map(c => c.text), ["え？", "「無理？」って聞いた。"]);
});

test("a brief reply stands alone and shared cuts move into real silence, even if recognition ran late", () => {
  const reply = [
    { text: "へえ、", start: 0.1, end: 0.5 },
    { text: "じゃあ後で聞こう。", start: 0.9, end: 2.8 },
    { text: "今は忙しいし。", start: 2.8, end: 4 },
  ];
  const cues = groupWords(reply, 5, undefined, [[0.49, 0.89], [2.5, 2.76]]);
  assert.equal(cues.length, 3);
  assert.equal(cues[0].text, "へえ、");
  assert.ok(cues[1].end > 2.5 && cues[1].end <= cues[2].start && cues[2].start < 2.76);
  const distant = [[0, 0.1], [1.5, 1.9], [3.21, 3.44]];
  assert.deepEqual(groupWords(reply, 5, undefined, distant), groupWords(reply, 5));
});

test("an emphatic ending and a new question can separate, while a quoted continuation stays together", () => {
  const line = [
    { text: "もう言ったって、", start: 0.1, end: 1.35 },
    { text: "それどういう意味？", start: 1.35, end: 2.7 },
  ];
  assert.equal(groupWords(line, 3, undefined, [[1.29, 1.41]]).length, 2);
  assert.equal(groupWords(line, 3).length, 1);
  line[1].text = "聞いたんだけど。";
  assert.equal(groupWords(line, 3, undefined, [[1.29, 1.41]]).length, 1);
});

test("word questions reach Gemini with a none option and weak or invalid answers are dropped", async () => {
  const { chooseWords } = await import("../worker/words.ts");
  const question = { kind: "word", before: "そこで式を", target: "行った", after: "。", options: ["行く", "行う"] };
  const request = body => new Request("https://fluffest.com/api/word-senses", { method: "POST", body: JSON.stringify(body) });
  let sent;
  const reply = answers => async (url, init) => {
    assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/decisions");
    assert.equal(init.headers["x-goog-api-key"], "synthetic");
    assert.equal(init.redirect, "manual");
    sent = JSON.parse(init.body);
    return Response.json({ answers });
  };
  const env = { GEMINI_API_KEY: "synthetic" };
  const answer = (choice, confidence) => ({ type: "choice", choice, confidence });
  const result = await chooseWords(env, request([question, question, question, question]), reply({
    q0: answer("b", 0.95), q1: answer("b", 0.5), q2: answer("z", 0.99), q3: answer("e", 0.99),
  }));
  assert.deepEqual(await result.json(), [1, null, null, null]);
  assert.deepEqual(sent.questions.q0.criteria, { a: "行く", b: "行う", z: "None of these" });
  assert.match(sent.questions.q0.instructions, /そこで式を【行った】。/);
  assert.equal((await chooseWords({}, request([question]), assert.fail)).status, 503);
  for (const body of [[], [{ ...question, options: ["行く"] }], [{ ...question, before: "あ".repeat(161) }], null])
    assert.equal((await chooseWords(env, request(body), assert.fail)).status, 400);
  assert.equal((await chooseWords(env, request([question]), async () => new Response("slow", { status: 429 }))).status, 429);
  assert.equal((await chooseWords(env, request([question]), async () => { throw new Error("offline"); })).status, 502);
});

test("word answers are cached across restarts and rate limits are retried", async t => {
  const { senseCache } = await import("../tools/desktop/senses.mjs");
  const dir = await mkdtemp(join(tmpdir(), "kotoba-senses-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "word-senses.json");
  const sent = [];
  let busy = 1;
  const send = async questions => {
    if (busy-- > 0) return new Response(null, { status: 429 });
    sent.push(questions);
    return Response.json(questions.map(({ target }) => target === "雨" ? null : 1));
  };
  const ask = senseCache({ path, send, pause: 1 });
  assert.deepEqual(await (await ask([{ target: "行った" }, { target: "雨" }])).json(), [1, null]);
  assert.deepEqual(await (await senseCache({ path, send, pause: 1 })([{ target: "雨" }, { target: "通った" }, { target: "行った" }])).json(), [null, 1, 1]);
  assert.deepEqual(sent, [[{ target: "行った" }, { target: "雨" }], [{ target: "通った" }]]);
  const failed = senseCache({ path: join(dir, "other.json"), send: async () => new Response(null, { status: 503 }), pause: 1 });
  assert.equal((await failed([{ target: "行った" }])).status, 503);
});

test("a paid transcript that cannot be read is kept, logged and reused without another upload", async t => {
  const logged = [];
  let broken = true;
  const app = await fixture(t, {
    log: (video, stage, error) => logged.push([video, stage, error.message]),
    parse: reply => {
      if (broken) throw new Error("Missing speech times");
      return reply;
    },
  });
  const failed = await app.request(request);
  assert.match(failed.error, /保存しました/);
  assert.deepEqual(logged, [[id, "文字起こしを保存中", "Missing speech times"]]);
  assert.deepEqual(app.calls, ["audio", "speech"]);
  assert.deepEqual(await readdir(app.cache), [id + ".received.json"]);
  const ask = { ...request, action: "price" };
  const full = await app.request(ask);
  assert.equal(full.load, full.refresh);
  broken = false;
  const kept = await app.request(ask);
  assert.equal(kept.load, kept.regroup);
  assert.equal((await app.request(request)).cues.length, 5);
  assert.deepEqual(app.calls, ["audio", "speech", "group"]);
  assert.deepEqual(await readdir(app.cache), [id + ".ja.mai25.json"]);
});

test("a phrase of stray punctuation without a duration does not reject the transcript", () => {
  const word = (text, offsetMilliseconds, durationMilliseconds) => ({ text, offsetMilliseconds, durationMilliseconds });
  const spoken = (offset, text) => ({ speaker: 0, text, words: [word(text, offset, 400)] });
  const stray = { speaker: 1, text: "。", words: [word("。", 700, 0)] };
  assert.deepEqual(azureWords({ phrases: [spoken(100, "雨だ"), stray, spoken(900, "そうだね")] }).map(w => w.text), ["雨だ", "そうだね"]);
  assert.throws(() => azureWords({ phrases: [{ speaker: 0, text: "雨", words: [word("雨", 100, 0)] }] }), /Missing speech times/);
});

test("overlapping speakers each keep a whole subtitle, with silences and speakers shown to the model", async () => {
  const talk = [
    ["駅まで行くけ", 0.5, 2, 0], ["う", 2.02, 2.1, 1], ["ど、", 2.12, 2.2, 0], ["んうん。", 2.22, 2.6, 1],
    ["雨", 3.6, 4, 0], ["だね。", 4, 4.5, 0],
  ].map(([text, start, end, speaker]) => ({ text, start, end, speaker }));
  const signal = new AbortController().signal;
  const lines = await writeLines(talk, async ({ transcript }) => {
    assert.equal(transcript, "A: 駅まで行くけ\nB: う\nA: ど、\nB: んうん。\nA: (1.0)雨だね。");
    return ["A: 駅まで行くけど、", "B: うんうん。", "A: 雨だね。"];
  }, signal, () => {});
  assert.deepEqual(lines, [[0, 2], [1, 3], [4, 5]]);
  const cues = groupWords(talk, 6, lines);
  assert.deepEqual(cues.map(c => c.text), ["駅まで行くけど、", "うんうん。", "雨だね。"]);
  assert.ok(cues[0].end >= 2.2 && cues[1].start <= 2.02 && cues[1].end <= cues[2].start);
  const pause = [{ text: "あの、", start: 0, end: 0.5 }, { text: "ね。", start: 1.1, end: 1.4 }];
  await writeLines(pause, async ({ transcript }) => (assert.equal(transcript, "A: あの、(0.6)ね。"), ["A: あの、ね。"]), signal, () => {});
});

test("a wrong speaker label can be corrected, and a line nobody said is dropped", async () => {
  const talk = [
    ["明日は", 0, 0.5, 0], ["休み", 0.6, 1, 1], ["だよ。", 1, 1.4, 0], ["はい、", 2, 2.3, 2], ["お-", 2.6, 2.8, 1], ["おめでとう。", 2.9, 3.6, 1],
  ].map(([text, start, end, speaker]) => ({ text, start, end, speaker }));
  const reply = ["A: 明日は休みだよ。", "B: はい、", "B: はい、", "B: おーおめでとう。"];
  const lines = await writeLines(talk, async () => reply, new AbortController().signal, () => {});
  assert.deepEqual(groupWords(talk, 4, lines).map(c => c.text), ["明日は休みだよ。", "はい、", "お-おめでとう。"]);
});

test("a reply that adds, drops, corrects or reorders speech is never used", async () => {
  const signal = new AbortController().signal;
  const spoken = words.map(w => w.text).join("");
  const local = groupWords(words, 14.15);
  for (const lines of [
    null, [], replies.slice(1), [...replies, "A: おまけ。"], replies.toReversed(), replies.map(l => l.replace("めちゃくちゃ", "とても")),
    replies.map(l => l.slice(3)), replies.map(l => l.replace("A:", "B:")), ["A: 昨日", "A: " + spoken.slice(2)],
  ]) {
    const result = await writeLines(words, async () => lines, signal, () => {});
    assert.deepEqual(groupWords(words, 14.15, result), local);
  }
  const own = await writeLines(words, async () => ["A: 昨日さ", "A: " + spoken.slice(4).replaceAll("、", "")], signal, () => {});
  assert.equal(groupWords(words, 14.15, own).map(c => c.text).join(""), spoken);
});

test("sections are asked together, a changed one is asked again in halves, and a failure stops the rest", async () => {
  const many = Array.from({ length: 1500 }, (_, i) => ({ text: i % 5 === 4 ? "た。" : "考え", start: i * 0.5, end: i * 0.5 + 0.4 }));
  const signal = new AbortController().signal;
  const shown = [];
  let waiting = 0;
  let together = 0;
  let asked = 0;
  const answer = ({ transcript }) => transcript.replace(/^A: /, "").replace(/\(\d\.\d\)/g, "").split(/(?<=。)/).map(l => "A: " + l);
  const lines = await writeLines(many, async section => {
    const first = ++asked === 1;
    together = Math.max(together, ++waiting);
    await new Promise(resolve => setTimeout(resolve, 5));
    waiting--;
    return first ? ["A: 違う。"] : answer(section);
  }, signal, n => shown.push(n));
  assert.ok(together > 1 && together <= 20);
  assert.equal(asked, together + 2);
  assert.deepEqual(lines.flat(), many.map((_, i) => i));
  assert.equal(lines.length, 300);
  assert.deepEqual(shown, shown.toSorted((a, b) => a - b));
  assert.equal(shown.at(-1), 100);
  let stopped;
  await assert.rejects(writeLines(many, async (section, active) => {
    if (!section.after) throw new Error("HTTP 503");
    await new Promise(resolve => active.addEventListener("abort", resolve));
    stopped = true;
    active.throwIfAborted();
  }, signal, () => {}), /503/);
  assert.ok(stopped);
});
