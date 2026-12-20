import { execFileSync, spawnSync } from "node:child_process";
import { lstat, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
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
const { version } = JSON.parse(await readFile("node_modules/electron/package.json", "utf8"));
const [folder] = await packager({
  name: productName, appBundleId: "com.fluffest.kotoba", dir: join(output, "stage"), out: output,
  icon, platform: "darwin", arch: process.arch, electronVersion: version, asar: true, prune: false, overwrite: true,
});
const bundle = join(folder, productName + ".app");
execFileSync("codesign", ["--force", "--deep", "--sign", "-", bundle]);
execFileSync("codesign", ["--verify", "--deep", "--strict", bundle]);
const applications = join(homedir(), "Applications");
await mkdir(applications, { recursive: true });
const installed = join(applications, productName + ".app");
const previous = join(folder, "previous.bundle");
const existing = await lstat(installed).catch(error => {
  if (error.code !== "ENOENT") throw error;
});
if (existing) {
  const identifier = execFileSync("plutil", ["-extract", "CFBundleIdentifier", "raw", "-o", "-", join(installed, "Contents/Info.plist")], { encoding: "utf8" });
  if (!existing.isDirectory() || identifier.trim() !== "com.fluffest.kotoba") throw new Error("Unexpected app at " + installed);
  if (spawnSync("pgrep", ["-x", productName]).status !== 1) throw new Error("Quit " + productName + " before rebuilding.");
  await rename(installed, previous);
}
try {
  await rename(bundle, installed);
} catch (error) {
  if (existing) await rename(previous, installed);
  throw error;
}
if (existing) execFileSync("/usr/bin/trash", [previous]);
console.log(installed);
