import { readFileSync, readdirSync } from "node:fs";

const folder = "tools/pairs/";

export function pairClip(path) {
  const [, file] = /^\/pairs\/((?:tofugu|kanjialive)\/[a-z]+-\d\.mp3)$/.exec(path) ?? [];
  if (!file) return;
  try { return readFileSync(folder + file); }
  catch { return; }
}

export function pairClips() {
  return {
    name: "pair-clips",
    apply: "build",
    generateBundle() {
      for (const name of readdirSync(folder, { recursive: true }).filter(name => name.endsWith(".mp3")))
        this.emitFile({ type: "asset", fileName: "pairs/" + name.replaceAll("\\", "/"), source: readFileSync(folder + name) });
    },
  };
}
