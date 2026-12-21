import { test } from "node:test";
import assert from "node:assert/strict";
import { createChecker } from "../tools/checker.mjs";

const feature = "src/features/study/index.ts";
const external = "src/features/study/external/client.ts";
const override = "// @ts-expect-error external API missing field\nclient.read()";

test("only main connects public feature entry points", () => {
  const check = createChecker();
  check("src/main.tsx", 'import("./features/study/index.ts")');
  check(feature, 'import("./client.ts")');
  assert.throws(() => check("src/main.tsx", 'import "./features/study/client.ts"'), /boundary/);
  for (const source of [
    'import "../flashcards/index.ts"',
    'export * from "../flashcards/audio.ts"',
    'import("../flashcards/index.ts")',
    'type T = import("../flashcards/index.ts").Card',
    'import(path)',
    'require("../flashcards/index.ts")',
    'import "unapproved"',
  ]) assert.throws(() => check(feature, source));
});

test("reject unsafe types and inline comments", () => {
  for (const source of [
    "type T = any",
    "React.useEffect(fn)",
    'React["useEffect"](fn)',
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

test("the YouTube player uses public features and keeps its bridge private", () => {
  const check = createChecker();
  check("src/youtube/youtube.tsx", 'import "../features/mining/index.ts"');
  check("src/youtube/youtube.tsx", 'import "./bridge.ts"');
  assert.throws(() => check("src/youtube/youtube.tsx", 'import "../features/mining/editor.tsx"'), /boundary/);
  assert.throws(() => check(feature, 'import "../../youtube/bridge.ts"'), /boundary/);
});

test("only reviewed external effects can run in their owning module", () => {
  const check = createChecker();
  const file = "src/features/flashcards/attempt.ts";
  const effect = 'useEffect(function autoplayCard() { play(); }, [play]);';
  check(file, 'import { useEffect } from "react";' + effect);
  assert.throws(() => check(feature, effect), /No useEffect/);
  for (const source of [
    'import { useEffect as effect } from "react";',
    'useEffect(() => setValue(input), [input]);',
    'useEffect(function load() { fetch(url); }, [url]);',
    'useEffect(autoplayCard, [play]);',
    'React.useEffect(function autoplayCard() {}, []);',
    effect + effect,
  ]) assert.throws(() => check(file, source), /No useEffect/);
});
