import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createChecker } from "./checker.mjs";

const files = ["src", "tools", "tests", "worker"].flatMap((dir) =>
  readdirSync(dir, { recursive: true }).map((f) => join(dir, f).replaceAll("\\", "/")),
).filter(file => !file.includes("/."));
const check = createChecker();
for (const file of [...files, "vite.config.mjs", "cloudflare.config.ts"]) {
  if (!/\.(?:[cm]?[jt]sx?|html|css)$/.test(file)) continue;
  try {
    check(file, readFileSync(file, "utf8"));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
