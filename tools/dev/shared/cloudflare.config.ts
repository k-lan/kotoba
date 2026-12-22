import { bindings, defineConfig } from "cf/config";
import { previews } from "../../../previews.ts";
import * as entrypoint from "./worker.mjs" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "kotoba-shared-local",
    entrypoint,
    compatibilityDate: "2026-01-01",
    workersDev: false,
    previewUrls: false,
    env: {
      DB: bindings.d1({ id: previews.database, dev: { remote: true } }),
      MEDIA: bindings.r2({ name: previews.bucket, dev: { remote: true } }),
    },
  },
});
