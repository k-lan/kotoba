import { test } from "node:test";
import assert from "node:assert/strict";
import { understand } from "../src/contracts.ts";
import { annotator } from "../src/features/vocabulary/annotate.ts";
import { rank } from "../src/features/suggestions/rank.ts";
import { countWords, gather, suggestions } from "../worker/suggestions.ts";
import { database } from "./database.mjs";

const know = (...words) => annotator(words.map(word => ({ word, reading: "", status: "KNOWN" })));
const parts = (annotate, texts) => annotate(texts.map(text => ({ text, word: true })));

test("words built from known parts count as understood, and compounds with their own meaning do not", () => {
  const annotate = know("一緒", "店", "人", "基本", "死", "神", "学園", "祭", "いい");
  const read = Object.fromEntries(parts(annotate, ["一緒に", "お店", "この人", "基本的に", "学園祭", "だろう", "死神", "かたな", "魔法"])
    .map(({ text, unknown, plain }) => [text, !unknown || !!plain]));
  assert.deepEqual(read, { 一緒に: true, お店: true, この人: true, 基本的に: true, 学園祭: true, だろう: true, 死神: false, かたな: false, 魔法: false });
});

test("a word marked unknown is never called understood", () => {
  const annotate = annotator([{ word: "店", reading: "", status: "KNOWN" }, { word: "お店", reading: "", status: "UNKNOWN" }]);
  assert.deepEqual(parts(annotate, ["お店"]), [{ text: "お店", unknown: true }]);
});

test("understanding weighs words by how often they are said", () => {
  const word = (text, unknown) => ({ text, unknown });
  assert.equal(understand([[word("朝", false), 49]]), undefined);
  const result = understand([[word("朝", false), 95], [word("剣", true), 4], [{ ...word("帆", true), lemma: "帆船" }, 1], [word("。", true), 50]]);
  assert.deepEqual(result, { share: 0.95, level: "flow", fresh: [{ word: "剣", count: 4 }, { word: "帆船", count: 1 }] });
  for (const [known, level] of [[98, "easy"], [90, "stretch"], [80, "hard"]])
    assert.equal(understand([[word("朝", false), known], [word("剣", true), 100 - known]]).level, level);
});

const entry = (text, occurrences, wordId = 1000000) => ({ wordId, mainReading: { text }, occurrences });

test("Jiten word lists lose their readings, keep counts and leave names out", () => {
  assert.deepEqual(countWords([entry("朝[あさ]", 200), entry("虹[にじ]夏[か]", 41, 5579551), entry("剣", 2), entry("言[い]う", 2)]), [[200, "朝"], [2, "剣 言う"]]);
});

function store() {
  const DB = database();
  DB.sql.exec("CREATE TABLE IF NOT EXISTS observations(id TEXT PRIMARY KEY,session TEXT,kind TEXT,at_ms INTEGER,payload TEXT)");
  const saved = new Map();
  const MEDIA = {
    put: async (key, value) => { saved.set(key, value); },
    get: async key => saved.has(key) ? { body: saved.get(key), json: async () => JSON.parse(saved.get(key)) } : null,
  };
  return { DB, MEDIA, saved, shelf: () => JSON.parse(saved.get("suggestions/shelf.json")) };
}

function jiten() {
  const asked = [];
  const item = (deckId, mediaType, more) => ({ deckId, mediaType, originalTitle: "題" + deckId, ...more });
  async function send(input, init) {
    const url = new URL(input);
    asked.push({ url, init });
    const [, id, action] = url.pathname.match(/(\d+)\/(\w+)$/) ?? [];
    if (url.pathname.endsWith("get-media-decks")) {
      const type = Number(url.searchParams.get("mediaType"));
      const offset = Number(url.searchParams.get("offset"));
      if (type === 11) return Response.json({ data: offset ? [] : [item(900, 11, { tags: [{ name: "Learner Content" }] }), item(901, 11)] });
      return Response.json({ data: Array.from({ length: 10 }, (_, i) => item(type * 1000 + offset + i, type, { childrenDeckCount: 12, medianChildRuntimeSeconds: 1440 })) });
    }
    if (url.pathname.includes("get-similar-decks")) return Response.json([{ deck: { deckId: 7001, mediaType: 1 } }, { deck: { deckId: 7002, mediaType: 9 } }]);
    if (action === "detail") {
      const link = [{ url: "https://www.youtube.com/watch?v=abcdefghijk" }];
      return Response.json({ data: {
        mainDeck: item(Number(id), id === "7001" ? 1 : 11),
        subDecks: [1, 2, 3, 4].map(i => item(Number(id) * 10 + i, 11, { runtimeSeconds: i === 4 ? 60 : 600, links: link })),
      } });
    }
    if (action === "vocabulary") {
      const at = Number(url.searchParams.get("offset"));
      const words = [entry("朝[あさ]", 200), ...Array.from({ length: 199 }, (_, i) => entry("一[いち]" + i, 1)), entry("剣", 9)];
      return Response.json({ totalItems: words.length, data: { words: words.slice(at, at + 200) } });
    }
    return new Response(new Uint8Array([1]));
  }
  return { asked, send };
}

test("the shelf fills evenly, gives native channels first and never repeats a title", async () => {
  const env = store();
  const { asked, send } = jiten();
  await gather(env, send, Date.now(), 0);
  const { videos } = env.shelf();
  assert.equal(videos.length, 6);
  assert.deepEqual([...new Set(videos.map(({ kind }) => kind))].sort(), ["anime", "drama", "film", "youtube"]);
  assert.deepEqual({ ...videos[0], at: 0 }, {
    id: 9013, kind: "youtube", title: "題9013", channel: "題901", video: "abcdefghijk", minutes: 10, episodes: 1,
    genres: [], tags: [], rating: 0, speed: 0, words: [[200, "朝"], [9, "剣"], [1, Array.from({ length: 199 }, (_, i) => "一" + i).join(" ")]], at: 0,
  });
  await gather(env, send, Date.now(), 0);
  const ids = env.shelf().videos.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(asked.every(({ url, init }) => /(^|\.)jiten\.moe$/.test(url.hostname) && !init?.headers?.Authorization));
});

test("hidden titles leave, liked ones bring similar titles, and a Jiten failure keeps the shelf", async () => {
  const env = store();
  const { send } = jiten();
  await gather(env, send, Date.now(), 0);
  const post = body => suggestions(env, new Request("https://example.com", { method: "POST", body: JSON.stringify(body) }));
  const [hidden, liked] = env.shelf().videos.filter(({ kind }) => kind !== "youtube");
  assert.equal((await post({ action: "choose", id: hidden.id, choice: "hide" })).status, 204);
  assert.equal((await post({ action: "choose", id: liked.id, choice: "like" })).status, 204);
  assert.equal((await post({ action: "choose", id: liked.id, choice: "love" })).status, 400);
  const listed = await (await post({ action: "list" })).json();
  assert.ok(!listed.videos.some(({ id }) => id === hidden.id));
  assert.equal(listed.choices[liked.id], "like");
  await gather(env, send, Date.now(), 0);
  const after = env.shelf();
  assert.ok(after.videos.some(({ id }) => id === 7001));
  assert.ok(!after.videos.some(({ id }) => id === hidden.id || id === 7002));
  await gather(env, async () => new Response(null, { status: 429 }), Date.now(), 0);
  assert.equal(env.shelf().videos.length, after.videos.length);
  assert.deepEqual(env.shelf().seen, after.seen);
  assert.equal((await post({ action: "cover", id: liked.id })).headers.get("Content-Type"), "image/jpeg");
  assert.equal((await post({ action: "cover", id: 1 })).status, 404);
});

test("suggestions put the flow range first, mix kinds and follow what was liked", () => {
  const video = (id, kind, unknown, more) => ({ id, kind, title: "題", minutes: 0, episodes: 1, genres: [], tags: [], rating: 80, speed: 0, at: 0,
    words: [[100 - unknown, "朝"], [unknown, "剣"]], ...more });
  const videos = [
    video(1, "anime", 20), video(2, "anime", 5), video(3, "anime", 5, { genres: [7] }), video(4, "film", 5), video(5, "film", 1), video(6, "drama", 9),
  ];
  assert.deepEqual(rank(videos, {}, know("朝")).map(({ id }) => id), [2, 4, 3, 6, 5, 1]);
  const after = rank([...videos, video(7, "drama", 30, { genres: [7] })], { 7: "like" }, know("朝"));
  assert.deepEqual(after.map(({ id }) => id).slice(0, 3), [3, 4, 2]);
  assert.equal(after.find(({ id }) => id === 7).liked, true);
});
