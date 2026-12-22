import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const output = ".cloudflare/output/v1/";
const read = path => JSON.parse(readFileSync(output + path, "utf8"));
const { status } = spawnSync(resolve("node_modules/.bin/cf"), ["build", "--mode", "release"], {
  stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, CLOUDFLARE_PREVIEW_BUILD: "true" },
});
assert.equal(status, 0);
assert.equal(read("config.json").buildContext.isPreview, true);
const { env, previewUrls, workersDev, triggers = [] } = read("workers/default/worker.config.json");
assert.deepEqual([previewUrls, workersDev, triggers], [false, false, []]);
assert.deepEqual(Object.fromEntries(Object.entries(env).map(([name, value]) => [name, value.secretName ?? value.type])), {
  ASSETS: "assets",
  ANTHROPIC_KEY: "ANTHROPIC_API_KEY",
  AZURE_KEY: "AZURE_SPEECH_KEY",
  GEMINI_KEY: "GEMINI_API_KEY",
  AZURE_SPEECH_REGION: "text",
});
