import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cachedPages, dictionaryKey } from "../tools/dictionary-cache.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "kotoba-cache-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("dictionary pages survive a warm build with the same UTF-8 bytes, then regenerate on corruption or a new key", async t => {
  const dir = fixture(t);
  let builds = 0;
  const pages = new Map([
    ["heads/0.json", JSON.stringify({entries:["猫","ねこ","\0"]})],
    ["heads/variants.json", '[["ねこ","猫"]]'],
    ["dict/verbs.json", '{"行き":"行く"}'],
  ]);
  async function generate() {
    builds++;
    return pages;
  }
  assert.equal((await cachedPages(dir, "a", generate)).hit, false);
  const warm = await cachedPages(dir, "a", generate);
  assert.equal(warm.hit, true);
  assert.deepEqual(Array.from(warm.pages, ([name, bytes]) => [name, bytes.toString()]), [...pages]);
  assert.equal(builds, 1);
  assert.equal((await cachedPages(dir, "b", generate)).hit, false);
  const path = join(dir, "pages");
  const bytes = readFileSync(path);
  bytes[bytes.length - 3] ^= 1;
  writeFileSync(path, bytes);
  assert.equal((await cachedPages(dir, "b", generate)).hit, false);
  assert.equal(builds, 3);
  assert.equal((await cachedPages(dir, "b", generate)).hit, true);
});

test("dictionary cache keys follow the generators, dependencies and lockfile, independently of UI edits", t => {
  const dir = fixture(t);
  function write(file, content) {
    const path = join(dir, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  const inputs = ["pnpm-lock.yaml","tools/dictionary.mjs","tools/headwords.mjs","tools/dictionary-cache.mjs"];
  const packages = ["@johnmorrisdotca/jisho","@langle/ja","@langle/ja-en"].map(name => "node_modules/" + name + "/package.json");
  for (const file of inputs) write(file, "v1");
  for (const file of packages) write(file, '{"version":"1"}');
  const key = dictionaryKey(dir);
  write("src/main.tsx", "updated");
  assert.equal(dictionaryKey(dir), key);
  for (const file of [...inputs,...packages]) {
    const previous = dictionaryKey(dir);
    write(file, '{"version":"2"}');
    assert.notEqual(dictionaryKey(dir), previous);
  }
});

test("a failed dictionary build never replaces a good cache or hides a generation error", async t => {
  const dir = fixture(t);
  const generate = async () => new Map([["dict/0.json", "{}"]]);
  await cachedPages(dir, "a", generate);
  await assert.rejects(cachedPages(dir, "b", async () => { throw new Error("incomplete"); }), /incomplete/);
  assert.equal((await cachedPages(dir, "a", generate)).hit, true);
  const file = join(dir,"occupied");
  writeFileSync(file, "keep");
  t.mock.method(console, "warn", () => {});
  assert.equal((await cachedPages(file, "a", generate)).hit, false);
  assert.equal(console.warn.mock.callCount(), 2);
  assert.equal(readFileSync(file, "utf8"), "keep");
});
