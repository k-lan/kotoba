import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { builtFrom, desktopUpdates } from "../tools/desktop/updates.mjs";
import { sampleUpdate } from "../tools/dev/update.mjs";

async function setup(t, delay) {
  const dir = mkdtempSync(join(tmpdir(), "kotoba-update-"));
  const marker = join(dir, "marker");
  const sample = await sampleUpdate(dir, marker, delay);
  const states = [];
  const open = (build = sample.build) => desktopUpdates({ build, source: join(dir, "library/source"), log: join(dir, "update.log"), changed: state => states.push(state) });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  t.mock.method(console, "error", () => {});
  return { ...sample, dir, open, states, steps: () => existsSync(marker) ? readFileSync(marker, "utf8").trim().split("\n") : [] };
}

test("offer an update only when main changed a file inside the Mac app", async t => {
  const { commit, open, states } = await setup(t);
  const updates = open();
  await updates.check();
  await commit({ "web.tsx": "2" });
  await updates.check();
  assert.equal(updates.state, "none");
  await commit({ "main.mjs": "2" });
  await updates.check();
  assert.equal(updates.state, "available");
  await commit({ "main.mjs": "1" });
  await updates.check();
  assert.deepEqual(states, ["available", "none"]);
});

test("prepare the latest main, then install only after the app quits", async t => {
  const { commit, dir, open, states, steps } = await setup(t);
  const updates = open();
  await commit({ "main.mjs": "2" });
  await updates.check();
  updates.restart(() => assert.fail("Nothing is ready"));
  await updates.prepare();
  assert.deepEqual(states, ["available", "preparing", "ready"]);
  assert.equal(readFileSync(join(dir, "library/source/main.mjs"), "utf8"), "2");
  assert.deepEqual(steps(), ["install --frozen-lockfile", "desktop:package"]);
  let quits = 0;
  updates.restart(() => { quits++; });
  assert.equal(quits, 1);
  assert.equal(steps().length, 2);
  updates.close();
  for (let i = 0; i < 100 && steps().length < 3; i++) await wait(50);
  assert.equal(steps()[2], "desktop:install --reopen");
});

test("a cancelled quit or a plain quit installs nothing", async t => {
  const { commit, open, steps } = await setup(t);
  const updates = open();
  await commit({ "main.mjs": "2" });
  await updates.check();
  await updates.prepare();
  updates.restart(() => {});
  updates.stay();
  updates.close();
  await wait(300);
  assert.equal(steps().length, 2);
});

test("a failed build can be tried again", async t => {
  const { commit, git, open, states } = await setup(t);
  const updates = open();
  await commit({ "main.mjs": "2", broken: "" });
  await updates.check();
  await updates.prepare();
  assert.equal(updates.state, "failed");
  git("rm", "--quiet", "broken");
  await commit({});
  await updates.prepare();
  assert.deepEqual(states, ["available", "preparing", "failed", "preparing", "ready"]);
});

test("quitting while preparing stops the build", async t => {
  const { commit, open, steps } = await setup(t, 1);
  const updates = open();
  await commit({ "main.mjs": "2" });
  await updates.check();
  const work = updates.prepare();
  await wait(300);
  updates.close();
  await work;
  await wait(1200);
  assert.deepEqual(steps(), []);
  assert.equal(updates.state, "preparing");
});

test("a build with unpublished work is never offered an update", async t => {
  const { build, commit, dir, git, open } = await setup(t);
  git("checkout", "--quiet", "-b", "feature");
  const local = await commit({ "main.mjs": "mine" });
  git("checkout", "--quiet", "main");
  await commit({ "main.mjs": "2" });
  for (const id of [local, "0".repeat(40)]) {
    const updates = open({ ...build, commit: id });
    await updates.check();
    assert.equal(updates.state, "none");
  }
  const path = join(dir, "build.json");
  assert.equal(builtFrom(path), undefined);
  writeFileSync(path, JSON.stringify({ ...build, clean: false }));
  assert.equal(builtFrom(path), undefined);
  writeFileSync(path, JSON.stringify(build));
  assert.equal(builtFrom(path).commit, build.commit);
});
