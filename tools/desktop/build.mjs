import { build } from "esbuild";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { overlayCSS } from "../overlay-css.mjs";

const dir = "dist-desktop/stage";
const shared = { bundle: true, platform: "node", format: "cjs", target: "node24", external: ["electron"] };
await rm(dir, { force: true, recursive: true });
await mkdir(dir, { recursive: true });
await build({ ...shared, entryPoints: ["tools/desktop/main.mjs"], outfile: dir + "/main.cjs" });
await build({
  ...shared, entryPoints: ["tools/desktop/youtube.mjs"], outfile: dir + "/youtube.cjs",
  platform: "browser", minify: true, define: { OVERLAY_CSS: JSON.stringify(overlayCSS()) },
});
await cp("tools/desktop/local.cjs", dir + "/local.cjs");
await cp("src/extension/player.css", dir + "/player.css");
await cp("dist", dir + "/ui", { recursive: true });
await cp("migrations", dir + "/migrations", { recursive: true });
await writeFile(dir + "/package.json", JSON.stringify({
  name: "kotoba", productName: "Kotoba", version: "0.1.0", main: "main.cjs",
}));
