import { readFileSync } from "node:fs";

export function overlayCSS() {
  return ["src/features/mining/mining.css", "src/extension/overlay.css"]
    .map(path => readFileSync(path, "utf8")).join("\n");
}
