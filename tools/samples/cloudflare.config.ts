import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./worker.mjs" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "kotoba-samples-local",
    entrypoint,
    compatibilityDate: "2026-01-01",
    workersDev: false,
    previewUrls: false,
    env: {
      SAMPLES: bindings.worker({ worker: "kotoba", exportName: "Samples", dev: { remote: true } }),
    },
  },
});
