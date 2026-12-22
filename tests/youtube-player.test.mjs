import { test } from "node:test";
import assert from "node:assert/strict";
import { liveCaptions } from "../src/youtube/captions.ts";
import { changePanel } from "../src/youtube/menu.ts";
import { chooserKey, shortcut } from "../src/features/mining/keys.ts";
import { decode } from "../src/youtube/bridge.ts";
import { youtubeOrigin } from "../src/features/mining/model.ts";

test("video controls preserve navigation and distinct quick-save and preview actions", () => {
  for (const [key, action] of Object.entries({
    a: "previous", ArrowLeft: "previous", d: "next", ArrowRight: "next",
    s: "replay", ArrowDown: "replay", w: "hide", ArrowUp: "hide",
    g: "browser", c: "copy", q: "save", e: "edit", l: "group",
  })) assert.equal(shortcut({ key }), action);
  for (const modifier of ["ctrlKey", "altKey", "metaKey", "shiftKey", "isComposing"])
    assert.equal(shortcut({ key: "q", [modifier]: true }), undefined);
  assert.equal(shortcut({ key: "G", shiftKey: true }), "menu");
  assert.equal(shortcut({ key: "W", shiftKey: true }), undefined);
  assert.equal(shortcut({ key: "m" }), undefined);
  assert.equal(shortcut({ key: "f" }), undefined);
  assert.equal(shortcut({ key: "F" }, true), "fullscreen");
  assert.equal(shortcut({ key: "f", metaKey: true }, true), undefined);
  assert.equal(shortcut({ key: "q" }, true), "save");
});

test("choosing a word takes number keys, saves without one on 0 and cancels on Escape", () => {
  const words = ["用語", "解説"];
  assert.deepEqual(chooserKey({ key: "2" }, words), { word: "解説" });
  assert.deepEqual(chooserKey({ key: "0" }, words), { word: "" });
  assert.deepEqual(chooserKey({ key: "Escape" }, words), { word: undefined });
  for (const event of [{ key: "3" }, { key: "q" }, { key: "1", metaKey: true }]) assert.equal(chooserKey(event, words), undefined);
});

test("YouTube rolling captions keep their onset, finalize at a change and forget old text after seeking", () => {
  const timeline = liveCaptions();
  timeline.update("今日", 2);
  const more = timeline.update("今日は晴れ", 2.5);
  assert.equal(more.finished, false);
  assert.equal(more.current.start, 2);
  const next = timeline.update("雨です", 6);
  assert.equal(next.finished, true);
  assert.deepEqual(next.previous, { start: 2, end: 6, text: "今日は晴れ" });
  const cleared = timeline.update("", 8);
  assert.equal(cleared.current, undefined);
  assert.equal(cleared.previous.end, 8);
  timeline.reset();
  assert.equal(timeline.update("朝", 1).previous, undefined);
});

test("the desktop YouTube player preserves binary attachments and records only the selected video and final times", async () => {
  const file = decode({ type: "audio/webm", data: "AP+A" });
  assert.equal(file.type, "audio/webm");
  assert.deepEqual([...new Uint8Array(await file.arrayBuffer())], [0, 255, 128]);
  assert.deepEqual(youtubeOrigin("example_123", { start: 1.001, end: 4.7902, frame: 2.3 }), {
    source: "youtube:example_123", startMs: 1001, endMs: 4790, frameMs: 2300,
  });
});

test("the transcript and menu can be dismissed and restored independently of the subtitle shortcut", () => {
  const compact = { menu: "compact", transcript: false };
  const open = changePanel(compact, "toggle");
  assert.deepEqual(open, { menu: "open", transcript: false });
  const transcript = changePanel(open, "transcript");
  assert.equal(transcript.transcript, true);
  assert.deepEqual(changePanel(transcript, "minimize"), compact);
  assert.deepEqual(changePanel(open, "toggle"), compact);
  const hidden = changePanel(transcript, "hide");
  assert.deepEqual(hidden, { menu: "hidden", transcript: false });
  assert.deepEqual(changePanel(changePanel(hidden, "transcript"), "transcript"), hidden);
  assert.deepEqual(changePanel(hidden, "toggle"), open);
});
