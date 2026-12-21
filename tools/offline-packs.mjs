import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { interfaceFile } from "./desktop/interface.mjs";

export function dictionaryPacks(root) {
  const output = root + "/offline";
  mkdirSync(output, { recursive: true });
  const packs = [];
  const files = readdirSync(root, { recursive: true }).filter(name =>
    interfaceFile(name) || /^[\w-]+\.data-[\w-]+\.js$/.test(name) ||
    /^(heads|dict)\/[\w-]+\.(json|txt)$/.test(name));
  for (const group of [files.filter(interfaceFile), files.filter(name => !interfaceFile(name))]) {
    let entries = {};
    let bytes = 0;
    function emit() {
      const data = gzipSync(JSON.stringify(entries), { level: 4 });
      const version = createHash("sha256").update(data).digest("hex").slice(0, 24);
      writeFileSync(output + "/" + version + ".bin", data);
      packs.push({ version, paths: Object.keys(entries) });
      entries = {};
      bytes = 0;
    }
    for (const name of group.sort()) {
      const data = readFileSync(root + "/" + name);
      if (bytes && bytes + data.length > 4 * 1024 ** 2) emit();
      entries["/assets/" + name] = data.toString("utf8");
      bytes += data.length;
    }
    if (bytes) emit();
  }
  return packs;
}

export async function offlineWorker(root, html) {
  const packs = dictionaryPacks(root);
  const worker = await build({
    entryPoints: ["tools/dictionary-worker.mjs"], bundle: true, minify: true, write: false,
    target: "es2022", platform: "browser",
    define: {
      PACKS: JSON.stringify(packs),
      SHELL: JSON.stringify(html.replace("<html ", "<html data-offline ")),
    },
  });
  return worker.outputFiles[0].text;
}
