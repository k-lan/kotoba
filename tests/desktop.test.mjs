import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { studyFixture } from "../tools/dev/study.mjs";
import { hostedLibrary, browserLogin } from "../tools/desktop/hosted.mjs";
import { desktopService } from "../tools/desktop/service.mjs";
import { accountOrigin, allowedPage, destination, libraryOrigin, trusted, youtubePage } from "../tools/desktop/policy.mjs";

function fixture(t, options) {
  let updates = 0;
  const store = studyFixture(options);
  t.after(store.close);
  const session = {
    fetch(url, options) {
      assert.equal(new URL(url).origin, "https://fluffest.com");
      assert.equal(options.headers.get("Origin"), "https://fluffest.com");
      assert.equal(options.redirect, "error");
      const request = new Request(url, options);
      if (options.body) request.headers.set("Content-Length", options.body.byteLength);
      return store.handle(request);
    },
  };
  return () => {
    const app = desktopService({
      api: hostedLibrary(session, assert.fail, assert.fail), notify() { updates++; },
    });
    const post = (path, body) => app.handle(new Request(libraryOrigin + "/api/" + path, { method: "POST", body }));
    const webPost = (path, body) => store.handle(new Request("https://fluffest.com/api/" + path, { method: "POST", headers: { Origin: "https://fluffest.com" }, body }));
    return { ...app, post, webPost, updates: () => updates };
  };
}

const id = "sample_A-12";
const page = "https://www.youtube.com/watch?v=" + id;
const message = {
  kind: "save",
  card: {
    ja: "朝です。", target: "朝", definition: "あさ",
    origin: { source: "youtube:" + id, startMs: 500, frameMs: 700, endMs: 1000 },
  },
  audio: { type: "audio/webm", data: "AQID" },
  image: { type: "image/jpeg", data: "AP8=" },
};

test("desktop clients share cards, binary media and ratings through the hosted API", async t => {
  const launch = fixture(t);
  const one = launch();
  assert.equal((await (await one.post("today")).json()).due, 0);
  assert.equal((await one.fromPlayer(page, message)).added, true);
  assert.equal(one.updates(), 1);
  const two = launch();
  assert.deepEqual(await two.fromPlayer(page, message), { added: false });
  assert.equal(two.updates(), 1);
  const { id, note, due } = await (await two.post("today")).json();
  assert.equal(due, 1);
  assert.equal(note.ja, message.card.ja);
  assert.deepEqual([...await (await two.post("media?name=" + note.audio)).bytes()], [1, 2, 3]);
  assert.deepEqual([...await (await two.post("media?name=" + note.image)).bytes()], [0, 255]);
  const grade = await two.post("rate", JSON.stringify({ id, revision: 0, rating: 3 }));
  assert.ok(grade.ok);
  const three = launch();
  assert.equal((await (await three.post("today")).json()).reviewed, 1);
});

test("a fresh development Worker has no cards or media from another fixture", async t => {
  const first = fixture(t)();
  assert.equal((await first.fromPlayer(page, message)).added, true);
  const { note } = await (await first.post("today")).json();
  const fresh = fixture(t)();
  assert.equal((await (await fresh.post("today")).json()).due, 0);
  assert.equal((await fresh.post("media?name=" + note.audio)).status, 404);
  assert.equal((await fresh.post("media?name=" + note.image)).status, 404);
});

test("the isolated browser can only save captures from its current YouTube video", async t => {
  const app = fixture(t)();
  for (const other of ["https://example.org/", "https://www.youtube.com.example.org", "file:///"]) {
    assert.equal(youtubePage(other), false);
    assert.ok((await app.fromPlayer(other, message)).error);
  }
  assert.equal(trusted("kotoba://library.example/"), false);
  assert.equal((await app.handle(new Request(page))).status, 403);
  assert.ok((await app.fromPlayer(page + "x", message)).error);
  assert.ok((await app.fromPlayer(page, { kind: "captions", id: id + "x" })).error);
  assert.ok((await app.fromPlayer(page, { kind: "file" })).error);
  assert.equal(app.updates(), 0);
  assert.equal(destination("雨"), "https://www.youtube.com/results?search_query=%E9%9B%A8");
  assert.equal(destination("youtu.be/" + id), page);
});

test("YouTube sign-in pages can navigate without access to captions, cards or vocabulary", async t => {
  const app = fixture(t)();
  assert.equal(allowedPage(page), true);
  assert.equal(accountOrigin(page), "");
  for (const host of ["accounts.google.com", "accounts.youtube.com", "consent.youtube.com"]) {
    const url = "https://" + host + "/signin?continue=private&v=" + id;
    assert.equal(allowedPage(url), true);
    assert.equal(accountOrigin(url), "https://" + host);
    assert.equal(youtubePage(url), false);
    for (const request of [{ kind: "words" }, { kind: "captions", id }, message])
      assert.ok((await app.fromPlayer(url, request)).error);
  }
  for (const url of [
    "https://accounts.google.com.example.org/", "https://accounts.google.com@www.youtube.com/",
    "https://accounts.google.com:8888/", "http://accounts.google.com/", "https://www.google.com/",
    "blob:https://accounts.google.com/example", "javascript:alert(1)", "kotoba://library/",
  ]) assert.equal(allowedPage(url), false);
  assert.equal(app.updates(), 0);
});

test("YouTube sees the hosted vocabulary and its existing word status", async t => {
  const app = fixture(t, { sample: true })();
  const { words } = await app.fromPlayer(page, { kind: "words" });
  assert.deepEqual(words, [
    { word: "朝", reading: "あさ", status: "KNOWN" },
    { word: "雨", reading: "あめ", status: "KNOWN" },
  ]);
});

test("YouTube time is saved for the video it was spent on, even after moving to another", async t => {
  const app = fixture(t)();
  const spent = { kind: "time", id, activity: "watching", ms: 60000 };
  assert.deepEqual(await app.fromPlayer("https://www.youtube.com/watch?v=abcdef12345", spent), { timed: true });
  assert.deepEqual(await app.fromPlayer("https://www.youtube.com/", { ...spent, activity: "mining", ms: 5000 }), { timed: true });
  for (const change of [{ ms: 9e9 }, { ms: "x" }, { ms: 10 }, { activity: "speaking" }, { id: "../x" }])
    assert.ok((await app.fromPlayer(page, { ...spent, ...change })).error);
  assert.ok((await app.fromPlayer("https://accounts.google.com/", spent)).error);
  const today = (await (await app.post("stats")).json()).at(-1);
  assert.equal(today.watching, 60000);
  assert.equal(today.mining, 5000);
});

test("the desktop shell splits bounded subtitle batches for the YouTube player", async t => {
  const root = mkdtempSync(join(tmpdir(), "kotoba-split-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "ui/assets/dict"), { recursive: true });
  writeFileSync(join(root, "ui/assets/dict/verbs.json"), '{"stems":{"会い":"会う"}}');
  const app = desktopService({ root });
  const { lines } = await app.fromPlayer(page, { kind: "split", texts: ["会いに行った", ""] });
  assert.deepEqual(lines, [[
    { text: "会い", word: true, lemma: "会う" }, { text: "に", word: true }, { text: "行った", word: true, lemma: "行く" },
  ], []]);
  for (const texts of ["雨", [1], Array(51).fill("雨"), ["雨".repeat(2001)]])
    assert.ok((await app.fromPlayer(page, { kind: "split", texts })).error);
  const named = await app.fromPlayer(page, { kind: "split", texts: ["雪乃丞が来た"], names: ["雪乃丞"] });
  assert.equal(named.lines[0][0].text, "雪乃丞");
  for (const names of ["雪", [1], ["雪".repeat(7)], Array(201).fill("雪乃")])
    assert.ok((await app.fromPlayer(page, { kind: "split", texts: ["雨"], names })).error);
  assert.ok((await app.fromPlayer("https://accounts.google.com/", { kind: "split", texts: ["雨"] })).error);
});

test("only the original YouTube video can undo a new card and the removal survives restart", async t => {
  const launch = fixture(t);
  const app = launch();
  const { receipt } = await app.fromPlayer(page, message);
  const undo = { kind: "undoCreation", source: message.card.origin.source, receipt };
  const other = "https://www.youtube.com/watch?v=abcdef12345";
  assert.ok((await app.fromPlayer(other, undo)).error);
  assert.ok((await app.fromPlayer("https://accounts.google.com/", undo)).error);
  assert.deepEqual(await app.fromPlayer(other, { ...undo, source: "youtube:abcdef12345" }), { removed: false });
  assert.equal(app.updates(), 1);
  assert.deepEqual(await app.fromPlayer(page, undo), { removed: true });
  assert.equal(app.updates(), 2);
  assert.deepEqual(await app.fromPlayer(page, undo), { removed: false });
  const reopened = launch();
  assert.equal((await (await reopened.post("today")).json()).due, 0);
  assert.equal((await reopened.fromPlayer(page, message)).added, true);
});

test("web and desktop share dictionary searches and repeated opens without creating cards", async t => {
  const launch = fixture(t);
  const app = launch();
  const search = { id: "search", session: "session", kind: "dictionarySearch", at: 1, query: "雨" };
  assert.ok((await app.webPost("events", JSON.stringify([search]))).ok);
  for (let i = 0; i < 2; i++) {
    const row = { id: "word" + i, session: "session", at: 2 + i, kind: "dictionaryOpen", lemma: "雨", reading: "あめ" };
    assert.ok((await app.post("events", JSON.stringify([row]))).ok);
  }
  const reloaded = launch();
  const history = await (await reloaded.post("dictionary")).json();
  assert.deepEqual(history, await (await app.webPost("dictionary")).json());
  assert.equal(history.queries[0].query, "雨");
  assert.equal(history.words[0].opens, 2);
  assert.equal((await (await reloaded.post("today")).json()).due, 0);
  assert.deepEqual(await (await reloaded.post("words")).json(), []);
});

test("only library POSTs reach the host, with local media and credentials kept separate", async () => {
  let calls = 0;
  const session = {
    fetch(url, { headers, body }) {
      calls++;
      assert.equal(url, "https://fluffest.com/api/media?name=a%20b");
      assert.deepEqual([...headers], [["origin", "https://fluffest.com"]]);
      assert.equal(body, null);
      return new Response("bytes", { headers: { "Set-Cookie": "hidden", "Content-Type": "image/jpeg" } });
    },
  };
  const app = desktopService({
    api: hostedLibrary(session, assert.fail, assert.fail), media: { handle: () => new Response("local") },
  });
  const post = path => app.handle(new Request(libraryOrigin + path, {
    method: "POST", headers: { Cookie: "ignored", Authorization: "ignored", Origin: "https://example.org" },
  }));
  for (const path of ["/auth", "/api/admin", "//example.org/api/today", "/desktop"]) {
    assert.equal((await post(path)).status, 404);
  }
  assert.equal(await (await post("/__mining/open")).text(), "local");
  const response = await post("/api/media?name=a%20b");
  assert.equal(await response.text(), "bytes");
  assert.equal(response.headers.get("Content-Type"), "image/jpeg");
  assert.equal(response.headers.has("Set-Cookie"), false);
  assert.equal(calls, 1);
});

test("expired concurrent study and mining requests share one login and only retry explicit 401s", async () => {
  let prompts = 0;
  let signedIn = false;
  let writes = 0;
  const session = {
    async fetch(url, { body }) {
      if (!signedIn) return new Response(null, { status: 401 });
      if (url.endsWith("/api/create")) {
        assert.equal(new TextDecoder().decode(body), "saved");
        writes++;
        return new Response(null, { status: 503 });
      }
      return Response.json({ due: 1 });
    },
  };
  const api = hostedLibrary(session, async () => {
    prompts++;
    await new Promise(resolve => setImmediate(resolve));
    signedIn = true;
  }, assert.fail);
  const post = path => api(new Request(libraryOrigin + path, { method: "POST", body: "saved" }));
  const [today, create] = await Promise.all([post("/api/today"), post("/api/create")]);
  assert.equal(prompts, 1);
  assert.deepEqual(await today.json(), { due: 1 });
  assert.equal(create.status, 503);
  assert.equal(writes, 1);
});

test("logout clears only the study session even when it has already expired", async () => {
  const calls = [];
  const api = hostedLibrary({
    fetch: () => new Response(null, { status: 401 }),
    clearStorageData: options => calls.push(options),
  }, assert.fail, () => calls.push("closed"));
  assert.equal((await api(new Request(libraryOrigin + "/logout", { method: "POST" }))).status, 204);
  assert.deepEqual(calls, [{ storages: ["cookies"] }, "closed"]);
});

test("browser login returns one assertion to the requesting app over a temporary loopback port", async () => {
  const challenge = "a".repeat(43);
  const replies = [];
  const session = {
    cookies: { flushStore() { replies.push("saved"); } },
    fetch(url, { body }) {
      assert.equal(url, "https://fluffest.com/auth");
      replies.push(JSON.parse(body));
      return Response.json({ challenge });
    },
  };
  const link = Promise.withResolvers();
  const login = browserLogin(session, async url => link.resolve(url), AbortSignal.timeout(4000));
  const url = new URL(await link.promise);
  assert.equal(url.origin + url.pathname, "https://fluffest.com/desktop");
  const [port, state, value] = url.hash.slice(1).split(".");
  assert.equal(value, challenge);
  const origin = "http://127.0.0.1:" + port;
  const send = (path, source) => fetch(origin + "/finish/" + path, {
    method: "POST", headers: { Origin: source }, body: JSON.stringify({ id: "sample" }),
  });
  assert.equal((await fetch(origin + "/other")).status, 404);
  assert.equal((await fetch(origin + "/" + state)).status, 200);
  assert.equal((await send(state, "https://example.org")).status, 404);
  assert.equal((await send("wrong", origin)).status, 404);
  assert.equal((await send(state, origin)).status, 204);
  await login;
  assert.deepEqual(replies, [{}, { response: { id: "sample" } }, "saved"]);
  await assert.rejects(send(state, origin));
});

test("a cancelled login closes the callback", async () => {
  const controller = new AbortController();
  const link = Promise.withResolvers();
  const login = browserLogin({
    fetch: () => Response.json({ challenge: "b".repeat(43) }),
  }, async url => link.resolve(url), controller.signal);
  const [port, state] = new URL(await link.promise).hash.slice(1).split(".");
  controller.abort();
  await assert.rejects(login, { name: "AbortError" });
  await assert.rejects(fetch("http://127.0.0.1:" + port + "/" + state));
});

test("network failures never report success or retry a write", async () => {
  let attempts = 0;
  const api = hostedLibrary({
    fetch() { attempts++; throw new Error("Offline"); },
  }, assert.fail, assert.fail);
  const app = desktopService({ api, notify: assert.fail });
  await assert.rejects(app.fromPlayer(page, message), /Offline/);
  assert.equal(attempts, 1);
});

test("desktop and web translate automatically in opposite directions without grading", async t => {
  const calls = [];
  const AI = {
    async run(model, input) {
      calls.push({ model, input });
      return { choices: [{ finish_reason: "stop", message: { content: "  translated  " } }] };
    },
  };
  const { post, webPost } = fixture(t, { modelConfig: { AI } })();
  for (const [request, text, target] of [[post," Hello! ","ja"], [webPost,"またね","en"], [post,"海","en"]]) {
    const result = await request("translate", JSON.stringify({ text }));
    assert.deepEqual(await result.json(), { output: "translated", target });
    const { model, input } = calls.at(-1);
    assert.equal(model,"@cf/qwen/qwen3.8-27b");
    assert.match(input.messages[0].content, target === "ja" ? /Japanese/ : /English/);
    assert.equal(input.messages[1].content,text.trim());
    assert.equal(input.chat_template_kwargs.enable_thinking,false);
  }
  for (const text of ["  ", null, "a".repeat(1001)]) {
    assert.equal((await post("translate",JSON.stringify({ text }))).status,400);
  }
  assert.equal(calls.length,3);
  assert.equal((await (await post("today")).json()).reviewed,0);
  assert.equal((await fixture(t)().post("translate",'{"text":"hello"}')).status,503);
});

test("desktop subtitle vocabulary carries web exclusions and restoration", async t => {
  const { webPost, fromPlayer } = fixture(t, { sample: true })();
  for (const choice of ["exclude","include",null]) {
    assert.ok((await webPost("words/choice",JSON.stringify({ id:"雨",choice }))).ok);
    const { words } = await fromPlayer(page,{kind:"words"});
    assert.equal(words.find(w => w.word === "雨").choice ?? null,choice);
  }
});

test("installed UI refreshes from the authenticated host as one compatible release", async () => {
  const { dictionaryVersion, fetchInterface } = await import("../tools/desktop/interface.mjs");
  const names = ["index-new.js", "r01.data-static.js", "index-manifest.data-new.js", "app-new.css"];
  const dictionary = dictionaryVersion(names);
  assert.equal(dictionary, dictionaryVersion(["r01.data-static.js", "index-manifest.data-old.js"]));
  const files = {
    "/index.html": '<script src="/assets/index-new.js"></script><link href="/assets/app-new.css">',
    "/assets/index-new.js": "new",
    "/assets/Logo.es-new.js": "icon",
    "/assets/index-manifest.data-new.js": "new dictionary manifest",
    "/assets/app-new.css": "body{}",
  };
  let options;
  const session = { fetch(url, config) {
    options = { url, ...config };
    return Response.json({ dictionary, files });
  } };
  const ui = await fetchInterface(session, dictionary);
  assert.equal(options.url, "https://fluffest.com/assets/desktop-v1.json");
  assert.equal(options.redirect, "error");
  assert.equal(options.credentials, "include");
  const app = desktopService({ ui });
  for (const path of ["/words", "/assets/index-new.js", "/assets/index-manifest.data-new.js", "/assets/Logo.es-new.js"]) {
    const result = await app.handle(new Request(libraryOrigin + path));
    assert.equal(await result.text(), files[path] ?? files["/index.html"]);
    assert.match(result.headers.get("Content-Security-Policy"), /script-src 'self'/);
  }
  assert.equal(await fetchInterface(session,"different"),undefined);
  assert.equal(await fetchInterface({fetch: () => new Response(null,{status:401})},dictionary),undefined);
  assert.equal(await fetchInterface({fetch: () => { throw new Error("offline"); }},dictionary),undefined);
  files["/assets/../main.cjs"] = "invalid";
  assert.equal(await fetchInterface(session,dictionary),undefined);
  delete files["/assets/../main.cjs"];
  delete files["/assets/app-new.css"];
  assert.equal(await fetchInterface(session,dictionary),undefined);
});

test("YouTube and web marks change vocabulary without grading or creating cards", async t => {
  const { webPost, fromPlayer, updates } = fixture(t, { sample: true })();
  const data = async path => (await webPost(path)).json();
  const original = await data("today");
  const mark = { word: "マジか", reading: "", status: "KNOWN" };
  const send = { kind: "mark", mark, id };
  assert.ok((await fromPlayer(page, { ...send, id:"wrong" })).error);
  assert.ok((await fromPlayer("https://accounts.google.com/", send)).error);
  assert.equal(updates(), 0);
  assert.ok((await fromPlayer(page, send)).marked);
  assert.equal(updates(), 1);
  const read = async () => (await data("words")).filter(row => row.word === mark.word);
  assert.equal((await read())[0].status, "KNOWN");
  for (const status of ["IGNORED","UNKNOWN","DECK","KNOWN"]) {
    assert.ok((await webPost("words/choice",JSON.stringify({ ...mark, status }))).ok);
    const matches = await read();
    assert.equal(matches.length, 1);
    const { words } = await fromPlayer(page,{kind:"words"});
    const result = words.find(w => w.word === mark.word);
    if (status === "IGNORED") assert.equal(result.choice, "exclude");
    else {
      assert.equal(result.choice,"include");
      assert.equal(result.status,status);
    }
  }
  assert.equal((await webPost("words/choice", JSON.stringify({ ...mark, word:"!!" }))).status,400);
  assert.deepEqual(await data("today"), original);
});

test("speech readiness stays behind the hosted session and only returns status", async t => {
  assert.equal((await fixture(t)().post("speech?ready")).status, 503);
  const { post } = fixture(t, { modelConfig: { AZURE_SPEECH_KEY: "synthetic", AZURE_SPEECH_REGION: "westus" } })();
  const response = await post("speech?ready");
  assert.equal(response.status, 204);
  assert.equal(await response.text(), "");
  assert.equal((await post("speech", "wrong type")).status, 415);
});

test("subtitle lines come from a complete reply, and the transcript is sent with its context", async t => {
  const outputs = ["<lines>\nA: そうだね。\n\nB: 行こう\n</lines>", "A: そうだね。", "<lines>\nA: そう"];
  const network = globalThis.fetch;
  t.after(() => { globalThis.fetch = network; });
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "https://api.anthropic.com/v1/messages");
    const sent = JSON.parse(init.body);
    assert.equal(sent.model, "claude-sonnet-5-6");
    assert.deepEqual(sent.output_config, { effort: "low" });
    assert.equal(sent.messages[0].content[0].text, "<before>\n\n</before>\n<transcript>\nA: そうだね。\nB: 行こう\n</transcript>\n<after>\nA: うん\n</after>");
    if (!outputs.length) return Response.json({ type: "error", error: { type: "invalid_request_error", message: "no credits" } }, { status: 400 });
    return Response.json({
      type: "message", id: "synthetic", model: sent.model, role: "assistant", stop_reason: "end_turn",
      content: [{ type: "text", text: outputs.shift() }], usage: { input_tokens: 1, output_tokens: 1 },
    });
  };
  const { post } = fixture(t, { modelConfig: { ANTHROPIC_KEY: { get: async () => "synthetic" } } })();
  const body = JSON.stringify({ before: "", transcript: "A: そうだね。\nB: 行こう", after: "A: うん" });
  assert.deepEqual(await (await post("subtitle-lines", body)).json(), ["A: そうだね。", "B: 行こう"]);
  for (let n = 0; n < 2; n++) assert.equal((await post("subtitle-lines", body)).status, 502);
  assert.equal((await post("subtitle-lines", body)).status, 503);
  for (const bad of [null, [], { transcript: "文" }, { before: "", transcript: "", after: "" }, { before: "", transcript: "文".repeat(12001), after: "" }])
    assert.equal((await post("subtitle-lines", JSON.stringify(bad))).status, 400);
});

test("a word on a YouTube video opens the dictionary, and no other page can open it", async () => {
  const sent = [];
  const app = desktopService({ api: assert.fail, notify: (...event) => sent.push(event) });
  assert.deepEqual(await app.fromPlayer(page, { kind: "dictionary", text: "要約" }), { opened: true });
  assert.ok((await app.fromPlayer("https://accounts.google.com/?v=" + id, { kind: "dictionary", text: "要約" })).error);
  for (const text of ["", "あ".repeat(101), { word: "要約" }]) assert.ok((await app.fromPlayer(page, { kind: "dictionary", text })).error);
  assert.deepEqual(sent, [["dictionary", "要約"]]);
});

test("a Netflix line is saved as text and can be undone only from its title", async t => {
  const app = fixture(t)();
  const netflix = "https://www.netflix.com/watch/81234567";
  const source = "netflix:81234567";
  const card = { ...message.card, origin: { ...message.card.origin, source } };
  assert.ok((await app.fromPlayer(netflix, { ...message, card })).error);
  assert.ok((await app.fromPlayer(page, { kind: "save", card })).error);
  const { added, receipt } = await app.fromPlayer(netflix, { kind: "save", card });
  assert.equal(added, true);
  const [saved] = (await (await app.post("cards")).json()).items;
  assert.deepEqual([saved.source, saved.startMs, saved.audio], [source, 500, null]);
  assert.ok((await app.fromPlayer("https://www.netflix.com/watch/81234568", { kind: "undoCreation", source, receipt })).error);
  assert.deepEqual(await app.fromPlayer(netflix, { kind: "undoCreation", source, receipt }), { removed: true });
});
