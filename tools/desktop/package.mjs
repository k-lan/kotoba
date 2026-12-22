import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { packager } from "@electron/packager";
import { Resvg } from "@resvg/resvg-js";

if (process.platform !== "darwin") throw new Error("Run the macOS packager on a Mac.");
const output = ".build/desktop";
const { productName } = JSON.parse(await readFile(join(output, "stage/package.json"), "utf8"));
const iconset = join(output, "app.iconset");
const icon = join(output, "app.icns");
await mkdir(iconset, { recursive: true });
const svg = await readFile("tools/desktop/icon.svg");
for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    const png = new Resvg(svg, { fitTo: { mode: "width", value: size * scale } }).render().asPng();
    await writeFile(join(iconset, "icon_" + size + "x" + size + (scale === 2 ? "@2x" : "") + ".png"), png);
  }
}
execFileSync("iconutil", ["-c", "icns", iconset, "-o", icon]);
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
await writeFile(join(output, "stage/build.json"), JSON.stringify({
  commit: git("rev-parse", "HEAD"), clean: !git("status", "--porcelain", "--untracked-files=no"),
  remote: git("config", "--default", "", "--get", "remote.origin.url"), files: JSON.parse(await readFile(join(output, "sources.json"), "utf8")),
}));
const { version } = JSON.parse(await readFile("node_modules/electron/package.json", "utf8"));
const [folder] = await packager({
  name: productName, appBundleId: "com.fluffest.kotoba", dir: join(output, "stage"), out: output,
  icon, platform: "darwin", arch: process.arch, electronVersion: version, asar: true, prune: false, overwrite: true,
});
const bundle = join(folder, productName + ".app");
execFileSync("codesign", ["--force", "--deep", "--sign", "-", bundle]);
execFileSync("codesign", ["--verify", "--deep", "--strict", bundle]);
console.log(bundle);
