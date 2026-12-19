import { build } from "esbuild";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";

const local = process.argv.includes("--local");
const origin = local ? "http://localhost:5173" : "https://fluffest.com";
const outdir = local ? "dist-extension-local" : "dist-extension";
const style = ["src/features/mining/mining.css", "src/extension/overlay.css"]
  .map(path => readFileSync(path, "utf8")).join("\n");
await build({
  entryPoints: ["src/extension/background.ts", "src/extension/kotoba.ts", "src/extension/youtube.tsx"],
  outdir, bundle: true, minify: true, target: "chrome120", format: "iife",
  define: { KOTOBA: JSON.stringify(origin), OVERLAY_CSS: JSON.stringify(style) },
});
copyFileSync("src/extension/player.css", outdir + "/player.css");
const app = origin + "/*";
const manifest = {
  manifest_version: 3, version: "0.1.0",
  name: "Kotoba" + (local ? " (Local)" : ""),
  description: "YouTubeの字幕から音声と画像付きの例文カードを作成します。",
  action: { default_title: "Kotoba · YouTubeで例文を追加" },
  host_permissions: [app],
  background: { service_worker: "background.js" },
  content_scripts: [
    { matches: [app], js: ["kotoba.js"] },
    { matches: ["https://www.youtube.com/*"], js: ["youtube.js"], css: ["player.css"] },
  ],
};
writeFileSync(outdir + "/manifest.json", JSON.stringify(manifest, null, 2) + "\n");
