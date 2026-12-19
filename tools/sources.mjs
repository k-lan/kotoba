import { existsSync } from "node:fs";
import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const folder = fileURLToPath(new URL("../imports/2026-12-19/", import.meta.url));

export function sourcePath(source) {
  const name = source === "anki" ? "naisu v2.apkg" : "migaku-vocabulary-starting-point-2026-12-19.json";
  const path = join(folder, name);
  if (existsSync(path)) return path;
  return join(homedir(), source === "anki" ? "Documents/Skydive" : "kotoba/private", name);
}

export async function requireArchive(path) {
  const file = await open(path, "r");
  try {
    const header = Buffer.alloc(64);
    await file.read(header, 0, header.length, 0);
    if (header.toString("ascii").startsWith("version https://git-lfs.github.com/spec/v1"))
      throw new Error("This is a Git LFS pointer. Run git lfs pull before inspecting the deck.");
  } finally {
    await file.close();
  }
}
