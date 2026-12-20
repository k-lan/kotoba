import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./dist-worker/index.mjs" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "kotoba",
    entrypoint,
    compatibilityDate: "2026-01-01",
    workersDev: false,
    previewUrls: false,
    domains: ["fluffest.com"],
    assets: { runWorkerFirst: true, htmlHandling: "none" },
    env: {
      ASSETS: bindings.assets(),
      ANTHROPIC_API_KEY: bindings.secret(),
      DB: bindings.d1({ name: "kotoba-dev", id: "8530cf23-9eb2-45c5-9767-34c0a2abc3c7" }),
      MEDIA: bindings.r2({ name: "kotoba-media" }),
    },
  },
});
