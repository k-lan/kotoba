import { build } from "esbuild";
import { pieceFile } from "../dictionary.mjs";
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";

const dir = ".build/desktop/stage";
const shared = { bundle: true, platform: "node", format: "cjs", target: "node24", external: ["electron"] };
const pieces = {
  name: "dictionary-pieces",
  setup({ onResolve }) {
    onResolve({ filter: /\.data\.js$/ }, ({ path, importer }) => {
      const piece = pieceFile(path, importer.replaceAll("\\", "/"));
      return piece && { path: "./ui/" + piece.fileName, external: true };
    });
  },
};
await rm(dir, { force: true, recursive: true });
await mkdir(dir, { recursive: true });
const main = await build({ ...shared, metafile: true, entryPoints: ["tools/desktop/main.mjs"], outfile: dir + "/main.cjs", plugins: [pieces] });
const styles = ["src/scroll-fade.css", "src/words.css", "src/features/mining/mining.css", "src/youtube/overlay.css"];
const overlayCSS = (await Promise.all(styles.map(file => readFile(file, "utf8")))).join("\n");
const overlay = await build({
  ...shared, metafile: true, entryPoints: ["tools/desktop/youtube.mjs"], outfile: dir + "/youtube.cjs",
  platform: "browser", minify: true, define: { OVERLAY_CSS: JSON.stringify(overlayCSS) },
});
if ((await stat(dir + "/youtube.cjs")).size > 1024 * 1024) throw new Error("Check YouTube preload for bundled dictionary data");
await cp("tools/desktop/local.cjs", dir + "/local.cjs");
await cp("src/youtube/player.css", dir + "/player.css");
await cp(".build/web", dir + "/ui", { recursive: true, filter: path => !path.endsWith("/desktop-v1.json") && !path.endsWith("/assets/offline") });
await writeFile(dir + "/package.json", JSON.stringify({
  name: "kotoba", productName: "復習", version: "0.3.1", main: "main.cjs",
}));
const bundled = [main, overlay].flatMap(({ metafile }) => Object.values(metafile.outputs))
  .flatMap(({ inputs }) => Object.keys(inputs).filter(file => inputs[file].bytesInOutput && /^(src|tools|worker)\//.test(file)));
await writeFile(".build/desktop/sources.json", JSON.stringify([...new Set([
  ...bundled, ...styles, "src/youtube/player.css", "tools/desktop/local.cjs", "tools/desktop/icon.svg", "tools/desktop/build.mjs", "tools/desktop/package.mjs",
  "tools/dictionary.mjs", "tools/headwords.mjs", "tools/frequency.mjs", "tools/skipped-words.txt", "pnpm-lock.yaml",
])].sort()));
