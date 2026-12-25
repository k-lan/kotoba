import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const file = "ios/parity.json";
const folder = ".claude/skills/verify-kotoba/features/";
const places = ["phone", "web", "desktop"];

export const mirrored = {
  "src/features/flashcards/review.tsx": "ReviewView.swift",
  "src/features/flashcards/media.tsx": "ReviewView.swift",
  "src/features/flashcards/interactions.ts": "ReviewView.swift",
  "src/features/flashcards/attempt.ts": "ReviewView.swift",
  "src/features/flashcards/wave.ts": "Player.swift",
  "src/features/study/index.ts": "Library.swift",
  "src/features/controls/menu.tsx": "HomeView.swift",
};

export const readParity = () => JSON.parse(readFileSync(file, "utf8"));
export const fingerprint = path => createHash("sha256").update(readFileSync(path)).digest("hex").slice(0, 16);

export function parts() {
  return Object.fromEntries(readdirSync(folder).filter(name => name !== "README.md").map(name => {
    const [, list = ""] = /^## Sub-features\n([\s\S]*?)^## /m.exec(readFileSync(folder + name, "utf8")) ?? [];
    return [name.replace(".md", ""), [...list.matchAll(/^- `([\w-]+)`/gm)].map(match => match[1])];
  }));
}

export function unlisted({ features }, found = parts()) {
  return Object.entries(found).flatMap(([feature, names]) => {
    const entry = features[feature];
    if (places.includes(entry)) return [];
    return names.filter(name => !places.includes(entry?.[name])).map(name => feature + "/" + name);
  });
}

export function changed({ screens }) {
  return Object.keys(mirrored).filter(path => screens[path] !== fingerprint(path));
}

export function accept() {
  const parity = readParity();
  parity.screens = Object.fromEntries(Object.keys(mirrored).map(path => [path, fingerprint(path)]));
  writeFileSync(file, JSON.stringify(parity, null, 2) + "\n");
}
