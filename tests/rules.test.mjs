import { test } from "node:test";
import assert from "node:assert/strict";
import { createChecker } from "../tools/checker.mjs";

const feature = "src/features/anki/index.ts";
const external = "src/features/anki/external/client.ts";
const override = "// @ts-expect-error external API missing field\nclient.read()";

test("only main connects public feature entry points", () => {
  const check = createChecker();
  check("src/main.ts", 'import("./features/anki/index.ts")');
  check(feature, 'import("./parser.ts")');
  assert.throws(() => check("src/main.ts", 'import "./features/anki/parser.ts"'), /boundary/);
  for (const source of [
    'import "../flashcards/index.ts"',
    'export * from "../flashcards/audio.ts"',
    'import("../flashcards/index.ts")',
    'type T = import("../flashcards/index.ts").Card',
    'import(path)',
    'require("../flashcards/index.ts")',
    'import "papaparse"',
  ]) assert.throws(() => check(feature, source));
});

test("reject unsafe types and inline comments", () => {
  for (const source of [
    "type T = any",
    "x as string",
    "<number>x",
    "x!",
    "f( /* hidden */ x)",
    "const x = 1; // trailing",
    "// @ts-ignore\nf()",
  ]) assert.throws(() => createChecker()(feature, source), /No /);
});

test("one documented external API exception across all features", () => {
  const check = createChecker();
  assert.throws(() => check(feature, override), /No comments/);
  check(external, override);
  assert.throws(() => check("src/features/b/external/api.ts", override), /No comments/);
});
