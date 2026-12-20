import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desktopService } from "../tools/desktop/service.mjs";
import { accountOrigin, allowedPage, destination, libraryOrigin, trusted, youtubePage } from "../tools/desktop/policy.mjs";

function fixture(t) {
  let app;
  let updates = 0;
  const dir = mkdtemp(join(tmpdir(), "kotoba-desktop-"));
  t.after(async () => {
    app?.close();
    await rm(await dir, { recursive: true, force: true });
  });
  return async () => {
    app?.close();
    app = desktopService({
      data: await dir, root: process.cwd(), temp: await dir, notify() { updates++; },
    });
    const post = (path, body) => app.handle(new Request(libraryOrigin + "/api/" + path, { method: "POST", body }));
    return { ...app, post, updates: () => updates };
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

test("desktop library starts empty and retains cards, binary media and ratings across restarts", async t => {
  const launch = fixture(t);
  const one = await launch();
  assert.equal((await (await one.post("home")).json()).due, 0);
  assert.equal((await one.fromYoutube(page, message)).added, true);
  assert.equal(one.updates(), 1);
  const two = await launch();
  assert.deepEqual(await two.fromYoutube(page, message), { added: false });
  assert.equal(two.updates(), 1);
  const { id, note, due } = await (await two.post("today")).json();
  assert.equal(due, 1);
  assert.equal(note.ja, message.card.ja);
  assert.deepEqual([...await (await two.post("media?name=" + note.audio)).bytes()], [1, 2, 3]);
  assert.deepEqual([...await (await two.post("media?name=" + note.image)).bytes()], [0, 255]);
  const grade = await two.post("rate", JSON.stringify({ id, revision: 0, rating: 3 }));
  assert.ok(grade.ok);
  const three = await launch();
  assert.equal((await (await three.post("home")).json()).reviewed, 1);
});

test("the isolated browser can only save captures from its current YouTube video", async t => {
  const app = await fixture(t)();
  for (const other of ["https://example.org/", "https://www.youtube.com.example.org", "file:///"]) {
    assert.equal(youtubePage(other), false);
    assert.ok((await app.fromYoutube(other, message)).error);
  }
  assert.equal(trusted("kotoba://library.example/"), false);
  assert.equal((await app.handle(new Request(page))).status, 403);
  assert.ok((await app.fromYoutube(page + "x", message)).error);
  assert.ok((await app.fromYoutube(page, { kind: "captions", id: id + "x" })).error);
  assert.ok((await app.fromYoutube(page, { kind: "file" })).error);
  assert.equal(app.updates(), 0);
  assert.equal(destination("雨"), "https://www.youtube.com/results?search_query=%E9%9B%A8");
  assert.equal(destination("youtu.be/" + id), page);
});

test("YouTube sign-in pages can navigate without access to captions, cards or vocabulary", async t => {
  const app = await fixture(t)();
  assert.equal(allowedPage(page), true);
  assert.equal(accountOrigin(page), "");
  for (const host of ["accounts.google.com", "accounts.youtube.com", "consent.youtube.com"]) {
    const url = "https://" + host + "/signin?continue=private&v=" + id;
    assert.equal(allowedPage(url), true);
    assert.equal(accountOrigin(url), "https://" + host);
    assert.equal(youtubePage(url), false);
    for (const request of [{ kind: "words" }, { kind: "captions", id }, message])
      assert.ok((await app.fromYoutube(url, request)).error);
  }
  for (const url of [
    "https://accounts.google.com.example.org/", "https://accounts.google.com@www.youtube.com/",
    "https://accounts.google.com:8888/", "http://accounts.google.com/", "https://www.google.com/",
    "blob:https://accounts.google.com/example", "javascript:alert(1)", "kotoba://library/",
  ]) assert.equal(allowedPage(url), false);
  assert.equal(app.updates(), 0);
});

test("Migaku vocabulary import accepts Japanese entries and preserves existing word status", async t => {
  const launch = fixture(t);
  const app = await launch();
  const item = { dictForm: "朝", secondary: "あさ", knownStatus: "KNOWN", language: "ja" };
  assert.equal(app.importVocabulary({ WordList: [item, { ...item, del: 1 }, { ...item, language: "en" }] }), 1);
  assert.equal(app.importVocabulary([{ ...item, knownStatus: "UNKNOWN" }]), 0);
  const { words } = await (await launch()).fromYoutube(page, { kind: "words" });
  assert.equal(words.length, 1);
  assert.equal(words[0].status, "KNOWN");
});

test("only the original YouTube video can undo a new card and the removal survives restart", async t => {
  const launch = fixture(t);
  const app = await launch();
  const { receipt } = await app.fromYoutube(page, message);
  const undo = { kind: "undoCreation", source: message.card.origin.source, receipt };
  const other = "https://www.youtube.com/watch?v=abcdef12345";
  assert.ok((await app.fromYoutube(other, undo)).error);
  assert.ok((await app.fromYoutube("https://accounts.google.com/", undo)).error);
  assert.deepEqual(await app.fromYoutube(other, { ...undo, source: "youtube:abcdef12345" }), { removed: false });
  assert.equal(app.updates(), 1);
  assert.deepEqual(await app.fromYoutube(page, undo), { removed: true });
  assert.equal(app.updates(), 2);
  assert.deepEqual(await app.fromYoutube(page, undo), { removed: false });
  const reopened = await launch();
  assert.equal((await (await reopened.post("home")).json()).due, 0);
  assert.equal((await reopened.fromYoutube(page, message)).added, true);
});

test("dictionary history and repeated opens persist without creating desktop cards", async t => {
  const launch = fixture(t);
  const app = await launch();
  const search = { id: "search", session: "session", kind: "dictionarySearch", at: 1, query: "雨" };
  assert.ok((await app.post("events", JSON.stringify([search]))).ok);
  for (let i = 0; i < 2; i++) {
    const row = { id: "word" + i, session: "session", at: 2 + i, kind: "dictionaryOpen", lemma: "雨", reading: "あめ" };
    assert.ok((await app.post("events", JSON.stringify([row]))).ok);
  }
  const reloaded = await launch();
  const history = await (await reloaded.post("dictionary")).json();
  assert.equal(history.queries[0].query, "雨");
  assert.equal(history.words[0].opens, 2);
  assert.equal((await (await reloaded.post("home")).json()).due, 0);
  assert.deepEqual(await (await reloaded.post("words")).json(), []);
});
