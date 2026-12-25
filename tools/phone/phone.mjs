import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { coreBridge, coreScript, palette } from "./core.mjs";
import { accept } from "./parity.mjs";

const folder = "ios/Kotoba/Generated/";
const [command = "open"] = process.argv.slice(2);

async function generate() {
  await mkdir(folder, { recursive: true });
  await Promise.all([
    coreScript().then(text => writeFile(folder + "core.js", text)),
    writeFile(folder + "CoreBridge.swift", coreBridge()),
    writeFile(folder + "Palette.swift", palette()),
  ]);
  console.log("Shared rules, types and colors written to " + folder);
}

if (command === "synced") accept();
else if (command === "generate") await generate();
else if (command === "open") {
  await generate();
  process.exitCode = spawnSync("open", ["ios/Kotoba.xcodeproj"], { stdio: "inherit" }).status ?? 1;
} else {
  console.error("Use ./run phone [generate | open | synced]");
  process.exitCode = 1;
}
