import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function dictionaryKey(root = ".") {
  const hash = createHash("sha256");
  for (const file of ["pnpm-lock.yaml", "tools/headwords.mjs", "tools/dictionary.mjs", "tools/dictionary-cache.mjs"]) {
    hash.update(readFileSync(join(root, file))).update("\0");
  }
  for (const name of ["@johnmorrisdotca/jisho", "@langle/ja", "@langle/ja-en"]) {
    const { version } = JSON.parse(readFileSync(join(root, "node_modules", name, "package.json"), "utf8"));
    hash.update(version).update("\0");
  }
  return hash.digest("hex");
}

function checksum(key, bytes) {
  return createHash("sha256").update(key).update(bytes).digest();
}

function restore(path, key) {
  const file = readFileSync(path);
  const body = file.subarray(32);
  if (!file.subarray(0,32).equals(checksum(key, body))) return;
  const pages = new Map();
  let offset = 0;
  while (offset < body.length) {
    const nameEnd = body.indexOf(0, offset);
    if (nameEnd < 0) return;
    const name = body.toString("utf8", offset, nameEnd);
    if (!/^(heads\/(\d+|initials|variants)|dict\/(\d+|verbs))\.json$/.test(name) || pages.has(name)) return;
    const end = body.indexOf(0, nameEnd + 1);
    if (end <= nameEnd + 1) return;
    pages.set(name, body.subarray(nameEnd + 1, end));
    offset = end + 1;
  }
  return pages.size ? pages : undefined;
}

export async function cachedPages(directory, key, generate) {
  const path = join(directory, "pages");
  try {
    const pages = restore(path, key);
    if (pages) return { pages, hit: true };
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("Dictionary cache read failed", error.code);
  }
  const pages = await generate();
  try {
    const chunks = [];
    for (const [name, json] of pages) chunks.push(Buffer.from(name + "\0"), Buffer.from(json), Buffer.from([0]));
    const body = Buffer.concat(chunks);
    mkdirSync(directory, { recursive: true });
    const temporary = path + "." + randomUUID();
    writeFileSync(temporary, Buffer.concat([checksum(key, body), body]), { flag: "wx" });
    renameSync(temporary, path);
  } catch (error) {
    console.warn("Dictionary cache write failed", error.code);
  }
  return { pages, hit: false };
}
