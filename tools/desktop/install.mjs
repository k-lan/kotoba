import { execFileSync, spawnSync } from "node:child_process";
import { lstat, mkdir, rename } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

if (process.platform !== "darwin") throw new Error("Install the Mac app on a Mac.");
const productName = "復習";
const reopen = process.argv.includes("--reopen");
const folder = resolve(".build/desktop", productName + "-darwin-" + process.arch);
const bundle = join(folder, productName + ".app");
const applications = process.env.KOTOBA_APPLICATIONS ?? join(homedir(), "Applications");
const installed = join(applications, productName + ".app");
const previous = join(folder, "previous.bundle");
const running = () => spawnSync("pgrep", ["-a", "-f", join(installed, "Contents/MacOS") + "/"]).status !== 1;

async function install() {
  execFileSync("codesign", ["--verify", "--deep", "--strict", bundle]);
  for (let tries = reopen ? 150 : 0; running(); tries--) {
    if (tries <= 0) throw new Error("Quit " + productName + " before rebuilding.");
    await wait(200);
  }
  await mkdir(applications, { recursive: true });
  const existing = await lstat(installed).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  if (existing) {
    const identifier = execFileSync("plutil", ["-extract", "CFBundleIdentifier", "raw", "-o", "-", join(installed, "Contents/Info.plist")], { encoding: "utf8" });
    if (!existing.isDirectory() || identifier.trim() !== "com.fluffest.kotoba") throw new Error("Unexpected app at " + installed);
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
}

try {
  await install();
} finally {
  if (reopen) execFileSync("open", [installed]);
}
