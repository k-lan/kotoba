import { test } from "node:test";
import assert from "node:assert/strict";
import { guardImports } from "../tools/imports.mjs";

const bundle = {
  "assets/index-a.js": { imports: [] },
  "assets/lexicon-b.js": { imports: ["assets/index-a.js", "assets/reader-c.js"] },
  "assets/reader-c.js": { imports: ["assets/index-a.js"] },
};
const guarded = guardImports('const load=()=>import("./lexicon-b.js")', bundle, new Set(["assets/index-a.js"]));
const start = (code, fetch, load) => new Function("fetch", "load", "setTimeout", code.replace(/import\("[^"]+"\)/, "load()") + ";return load$")(fetch, load, done => done());

test("a failed download never reaches import, which some browsers would remember until a reload", async () => {
  let down = true;
  const asked = [];
  let imported = 0;
  const run = start(guarded.replace("const load=", "const load$="), async path => {
    asked.push(path);
    return new Response("", { status: down && path.includes("reader") ? 503 : 200 });
  }, async () => { imported++; return "words"; });
  await assert.rejects(run(), /reader-c\.js/);
  assert.equal(imported, 0);
  assert.deepEqual([...new Set(asked)], ["/assets/lexicon-b.js", "/assets/reader-c.js"]);
  assert.equal(asked.length, 3);
  down = false;
  assert.equal(await run(), "words");
  assert.equal(imported, 1);
});

test("dictionary pieces are guarded and code without lazy imports is unchanged", () => {
  assert.match(guardImports('import("/assets/r127.data-0123456789abcdef.js")', {}, new Set()), /__ready\(\["\/assets\/r127\.data-0123456789abcdef\.js"\]\)/);
  assert.equal(guardImports('import{a}from"./index-a.js";a()', bundle, new Set()), 'import{a}from"./index-a.js";a()');
});
