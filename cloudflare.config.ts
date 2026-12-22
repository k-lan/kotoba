import { bindings, defineConfig, triggers } from "cf/config";
import { previews } from "./previews.ts";
import * as entrypoint from "./.build/worker/index.mjs" with { type: "cf-worker" };

const storeId = "7016387a4d884e99862f72cd739027c2";
if (!/^[0-9a-f]{32}$/.test(storeId)) throw new Error("Set storeId in cloudflare.config.ts to the Secrets Store ID");
const stored = (secretName: string) => bindings.secretsStoreSecret({ storeId, secretName });

const shared = {
  ASSETS: bindings.assets(),
  ANTHROPIC_KEY: stored("ANTHROPIC_API_KEY"),
  AZURE_KEY: stored("AZURE_SPEECH_KEY"),
  GEMINI_KEY: stored("GEMINI_API_KEY"),
  AZURE_SPEECH_REGION: bindings.text("westus2"),
  AI: bindings.ai(),
};
const production = {
  ...shared,
  DB: bindings.d1({ id: "8530cf23-9eb2-45c5-9767-34c0a2abc3c7" }),
  MEDIA: bindings.r2({ name: "kotoba-media" }),
};
const preview = {
  ...shared,
  DB: bindings.d1({ id: previews.database }),
  MEDIA: bindings.r2({ name: previews.bucket }),
  PREVIEW_KEY: stored("KOTOBA_PREVIEW_KEY"),
};

export default defineConfig(({ isPreview }) => ({
  worker: {
    name: "kotoba",
    entrypoint,
    compatibilityDate: "2026-01-01",
    workersDev: false,
    previewUrls: true,
    domains: ["fluffest.com"],
    assets: { runWorkerFirst: true, htmlHandling: "none" },
    observability: { logs: { enabled: true, invocationLogs: false } },
    env: isPreview ? preview : production,
    triggers: isPreview ? [] : [triggers.scheduled({ schedule: "17 * * * *" })],
  },
}));
