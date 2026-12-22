import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { pagePaths } from "../src/contracts.ts";

const folder = ".claude/skills/verify-kotoba/features/";
const files = readdirSync(folder).filter(file => file !== "README.md");
const map = files.map(file => readFileSync(folder + file, "utf8")).join("\n");
const missing = items => items.filter(item => !map.includes(item));
const help = "Add how to reach and drive it to " + folder;

test("every page and tab has verification steps", () => {
  const tabs = [...new Set(readFileSync("src/main.tsx", "utf8").matchAll(/tab === "(\w+)"/g).map(match => match[1]))];
  assert.ok(tabs.length, "No tabs found in src/main.tsx. Update this test");
  assert.deepEqual(missing([...pagePaths.map(path => "`" + path + "`"), ...tabs.map(tab => "`/words?tab=" + tab + "`")]), [], help);
});

test("every menu item and page link has verification steps", () => {
  for (const [source, file, pattern] of [
    ["menu", "menu.md", /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+/gu],
    ["navigation", "home.md", /(?<=label: ")[^"]+/g],
  ]) {
    const labels = readFileSync("src/features/controls/" + source + ".tsx", "utf8").match(pattern);
    assert.ok(labels, "No labels found in " + source + ".tsx. Update this test");
    const steps = readFileSync(folder + file, "utf8");
    assert.deepEqual([...new Set(labels)].filter(label => !steps.includes(label)), [], "Add how to reach and drive it to " + folder + file);
  }
});

test("the feature map lists every file", () => {
  const linked = [...readFileSync(folder + "README.md", "utf8").matchAll(/\]\(([\w-]+\.md)\)/g)].map(match => match[1]);
  assert.deepEqual(linked.toSorted(), files.toSorted());
});
