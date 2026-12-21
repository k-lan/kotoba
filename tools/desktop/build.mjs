import { build } from "esbuild";
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";

const dir = ".build/desktop/stage";
const shared = { bundle: true, platform: "node", format: "cjs", target: "node24", external: ["electron"] };
await rm(dir, { force: true, recursive: true });
await mkdir(dir, { recursive: true });
await build({ ...shared, entryPoints: ["tools/desktop/main.mjs"], outfile: dir + "/main.cjs" });
const overlayCSS = [
  await readFile("src/features/mining/mining.css", "utf8"),
  await readFile("src/youtube/overlay.css", "utf8"),
].join("\n");
await build({
  ...shared, entryPoints: ["tools/desktop/youtube.mjs"], outfile: dir + "/youtube.cjs",
  platform: "browser", minify: true, define: { OVERLAY_CSS: JSON.stringify(overlayCSS) },
});
if ((await stat(dir + "/youtube.cjs")).size > 1024 * 1024) throw new Error("Check YouTube preload for bundled dictionary data");
await cp("tools/desktop/local.cjs", dir + "/local.cjs");
await cp("src/youtube/player.css", dir + "/player.css");
await cp(".build/web", dir + "/ui", { recursive: true, filter: path => !path.endsWith("/desktop-v1.json") && !path.endsWith("/assets/offline") });
await writeFile(dir + "/package.json", JSON.stringify({
  name: "kotoba", productName: "復習", version: "0.3.1", main: "main.cjs",
}));
