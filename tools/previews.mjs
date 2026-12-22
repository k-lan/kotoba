import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { previews } from "../previews.ts";

const output = ".cloudflare/output/v1/";
const read = path => JSON.parse(readFileSync(output + path, "utf8"));
const { status } = spawnSync(resolve("node_modules/.bin/cf"), ["build", "--mode", "release"], {
  stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, CLOUDFLARE_PREVIEW_BUILD: "true" },
});
assert.equal(status, 0);
assert.equal(read("config.json").buildContext.isPreview, true);
const { env, previewUrls, workersDev, triggers = [] } = read("workers/default/worker.config.json");
assert.deepEqual([previewUrls, workersDev, triggers], [true, false, []]);
assert.deepEqual(Object.fromEntries(Object.entries(env).map(([name, value]) => [name, value.secretName ?? value.type])), {
  ASSETS: "assets",
  ANTHROPIC_KEY: "ANTHROPIC_API_KEY",
  AZURE_KEY: "AZURE_SPEECH_KEY",
  GEMINI_KEY: "GEMINI_API_KEY",
  AZURE_SPEECH_REGION: "text",
  AI: "ai",
  DB: "d1",
  MEDIA: "r2",
  ACCESS_TEAM: "text",
  ACCESS_AUD: "text",
});
assert.deepEqual([env.DB.id, env.MEDIA.name], [previews.database, previews.bucket]);
assert.notEqual(previews.database, "8530cf23-9eb2-45c5-9767-34c0a2abc3c7");
assert.notEqual(previews.bucket, "kotoba-media");
