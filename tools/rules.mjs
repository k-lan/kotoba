import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createChecker } from "./checker.mjs";

const files = ["src", "tools", "tests", "worker"].flatMap((dir) =>
  readdirSync(dir, { recursive: true }).map((f) => join(dir, f).replaceAll("\\", "/")),
);
const check = createChecker();
for (const file of [...files, "vite.config.mjs", "cloudflare.config.ts"]) {
  if (/\.(?:[cm]?[jt]sx?|html|css)$/.test(file)) check(file, readFileSync(file, "utf8"));
}
