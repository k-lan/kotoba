import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { captionLibrary } from "../tools/desktop/captions.mjs";
import { youtubeLink } from "../src/features/mining/youtube.ts";
import { japaneseTrack, parseCaptions, youtube } from "../tools/mining/youtube.mjs";

const id = "example_1-3";

test("YouTube links keep only a single video ID and the playback position", () => {
  for (const [link, start] of [
    ["https://www.youtube.com/watch?list=abc&v=" + id + "&t=1h2m3s", 3723],
    [" https://youtu.be/" + id + "?si=private&t=55 ", 55],
    ["m.youtube.com/shorts/" + id + "?feature=share", 0],
    ["youtube.com/embed/" + id + "?start=3", 3],
    ["youtube.com/live/" + id + "#t=4m", 240],
    ["http://youtube.com/watch?v=" + id + "&t=-1", 0],
  ]) assert.deepEqual(youtubeLink(link), { id, start });
});

test("reject unrelated URLs, lookalike hosts, playlist-only links and malformed video IDs", async () => {
  for (const link of ["", "file:///etc/hosts", "https://youtube.com.example.org/watch?v=" + id,
    "youtube.com/playlist?list=" + id, "youtu.be/" + id + "/extra", "youtube.com/watch?v=short",
    "https://user@youtube.com/watch?v=" + id, "https://youtu.be:1234/" + id])
    assert.equal(youtubeLink(link), undefined);
  for (const invalid of [id + "&list=other", "https://example.org", "../video.mkv", "user input"])
    await assert.rejects(youtube(invalid), /Invalid YouTube video ID/);
});

const auto = { events: [
  { tStartMs: 0, dDurationMs: 18000, id: 1 },
  { tStartMs: 1800, dDurationMs: 7800, segs: [{ utf8: "朝", acAsrConf: 0 }, { utf8: "です。" }] },
  { tStartMs: 2590, aAppend: 1, segs: [{ utf8: "\n" }] },
  { tStartMs: 2600, dDurationMs: 1300, segs: [{ utf8: " 雨だ。 " }] },
  { tStartMs: 9000, dDurationMs: 500, segs: [{ utf8: "夜" }] },
] };

test("automatic captions join Japanese segments, discard window updates and trim rolling overlap", () => {
  assert.deepEqual(parseCaptions(auto, true), [
    { start: 1.8, end: 2.6, text: "朝です。" },
    { start: 2.6, end: 3.9, text: "雨だ。" },
    { start: 9, end: 9.5, text: "夜" },
  ]);
});

test("missing captions allow sidecars and creator subtitles take priority over automatic captions", async t => {
  const dir = await mkdtemp(join(tmpdir(), "kotoba-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "video.ja.json3"), "invalid");
  await writeFile(join(dir, "video.en.json3"), JSON.stringify(auto));
  assert.equal(await japaneseTrack(dir, true), undefined);
  await writeFile(join(dir, "video.ja.json3"), JSON.stringify(auto));
  assert.equal(await japaneseTrack(dir, false), undefined);
  assert.equal((await japaneseTrack(dir, true)).title, "日本語");
  await writeFile(join(dir, "video.ja-orig.json3"), JSON.stringify(auto));
  assert.match((await japaneseTrack(dir, false)).title, /自動生成/);
  await writeFile(join(dir, "video.ja-xyz.json3"), JSON.stringify({ events: [
    { tStartMs: 0, dDurationMs: 5000, segs: [{ utf8: "朝です。\n雨です。" }] },
    { tStartMs: 4000, dDurationMs: 4000, segs: [{ utf8: "雨ですね。" }] },
  ] }));
  const track = await japaneseTrack(dir, false);
  assert.equal(track.title, "日本語");
  assert.deepEqual(track.cues[0], { start: 0, end: 5, text: "朝です。\n雨です。" });
});

test("captions of opened videos are kept and reused when YouTube fails", async t => {
  const dir = await mkdtemp(join(tmpdir(), "kotoba-captions-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const cues = [{ start: 0, end: 1, text: "雨だ。" }];
  let reply = async () => ({ title: "天気", automatic: false, cues });
  const load = captionLibrary({ folder: join(dir, "captions"), temp: dir, fetch: (...input) => reply(...input) });
  assert.deepEqual(await load("abcdefghijk"), cues);
  const { savedMs, ...saved } = JSON.parse(await readFile(join(dir, "captions/abcdefghijk.json"), "utf8"));
  assert.ok(savedMs > 0);
  assert.deepEqual(saved, { title: "天気", automatic: false, cues });
  reply = async () => { throw new Error("offline"); };
  assert.deepEqual(await load("abcdefghijk"), cues);
  await assert.rejects(load("zzzzzzzzzzz"), /offline/);
  reply = async () => ({ title: "無音", automatic: false, cues: [] });
  assert.deepEqual(await load("zzzzzzzzzzz"), []);
  assert.deepEqual(await readdir(join(dir, "captions")), ["abcdefghijk.json"]);
});
