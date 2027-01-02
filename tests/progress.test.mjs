import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { watchProgress } from "../tools/desktop/progress.mjs";

const id = "sample_A-12";
const page = "https://www.youtube.com/watch?v=" + id;
const message = { id, title: "雨の日", time: 83.7, duration: 600 };

function file(t) {
  const dir = mkdtempSync(join(tmpdir(), "kotoba-progress-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "watching.json");
}

test("a video's place survives a restart and opens at the same second", t => {
  const path = file(t);
  assert.equal(watchProgress(path).current, undefined);
  assert.equal(watchProgress(path).save(page, message), true);
  const later = watchProgress(path);
  assert.deepEqual(later.current, { site: "youtube", id, title: "雨の日", time: 83.7 });
  assert.equal(later.link(""), page + "&t=83s");
  assert.equal(later.link("https://www.youtube.com/"), page + "&t=83s");
  assert.equal(later.link(page + "&t=5s"), undefined);
});

test("a finished video is forgotten, but another video's ending keeps it", t => {
  const path = file(t);
  const progress = watchProgress(path);
  progress.save(page, message);
  assert.equal(progress.save("https://www.youtube.com/watch?v=sample_B-34", { ...message, id: "sample_B-34", time: 599 }), false);
  assert.equal(progress.current.id, id);
  assert.equal(progress.save(page, { ...message, time: 595 }), true);
  assert.equal(progress.current, undefined);
  assert.equal(watchProgress(path).current, undefined);
});

test("only the open YouTube video can save its place", t => {
  const path = file(t);
  const progress = watchProgress(path);
  for (const [url, data] of [
    ["https://example.org/watch?v=" + id, message], ["https://www.youtube.com/shorts/" + id, message],
    [page, { ...message, id: "sample_B-34" }], [page, { ...message, time: NaN }], [page, { ...message, time: 700 }],
    [page, { ...message, duration: Infinity }], [page, { ...message, title: 1 }], [page, undefined],
  ]) assert.equal(progress.save(url, data), false);
  assert.equal(progress.current, undefined);
  writeFileSync(path, "broken");
  assert.equal(watchProgress(path).current, undefined);
});

test("a Netflix title keeps its place and older saved places still open on YouTube", t => {
  const path = file(t);
  writeFileSync(path, JSON.stringify(message));
  assert.equal(watchProgress(path).link(""), page + "&t=83s");
  const netflix = "https://www.netflix.com/watch/81234567";
  assert.equal(watchProgress(path).save(netflix, { ...message, id: "81234567" }), true);
  assert.equal(watchProgress(path).link(page), netflix + "?t=83");
  assert.equal(watchProgress(path).save("https://www.netflix.com/browse", { ...message, id: "81234567" }), false);
});
