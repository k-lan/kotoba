import { createServer } from "vite";
import { readFileSync } from "node:fs";
import { zstdDecompressSync } from "node:zlib";
import { promisify } from "node:util";
import { buffer } from "node:stream/consumers";
import yauzl from "yauzl";
import { sourcePath } from "./sources.mjs";

function mediaIndex(bytes) {
  const files = new Map();
  let pos = 0;
  function number() {
    let value = 0;
    for (let shift = 0; shift < 35 && pos < bytes.length; shift += 7) {
      const b = bytes[pos++];
      value += (b & 127) * 2 ** shift;
      if (b < 128) return value;
    }
    throw new Error("Invalid Anki media index");
  }
  let index = 0;
  while (pos < bytes.length) {
    if (number() !== 10) throw new Error("Unexpected media entry");
    const length = number();
    const end = pos + length;
    if (end > bytes.length || number() !== 10) throw new Error("Missing media name");
    const size = number();
    if (pos + size > end) throw new Error("Truncated media name");
    files.set(bytes.toString("utf8", pos, pos + size), String(index++));
    pos = end;
  }
  return files;
}

const zip = await promisify(yauzl.open)(sourcePath("anki"), { lazyEntries: true, autoClose: false });
const entries = new Map();
await new Promise((resolve, reject) => {
  zip.on("error", reject).on("end", resolve).on("entry", entry => {
    entries.set(entry.fileName, entry);
    zip.readEntry();
  });
  zip.readEntry();
});
async function read(key) {
  const entry = entries.get(key);
  if (!entry || entry.uncompressedSize > 32000000) throw new Error("Missing or oversized media");
  const stream = await promisify(zip.openReadStream.bind(zip))(entry);
  return zstdDecompressSync(await buffer(stream), { maxOutputLength: 32000000 });
}

const index = mediaIndex(await read("media"));
const snapshot = readFileSync("private/collection.json");
const allowed = new Set(JSON.parse(snapshot).cards.flatMap(c => [c.note.audio, c.note.image]).filter(Boolean));
console.log(allowed.size, "media references,", [...allowed].filter(k => !index.has(k)).length, "unmatched");
const origin = "http://127.0.0.1:5174";
const server = await createServer({
  server: { host: "127.0.0.1", port: 5174, strictPort: true, cors: false },
  plugins: [{
    name: "local-study",
    transformIndexHtml(html) {
      return html.replace('<html lang="en">', '<html lang="en" data-study="local">');
    },
    configureServer(vite) {
      vite.middlewares.use("/__study", async (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        if (req.method !== "POST" || req.headers.origin !== origin || req.headers.host !== "127.0.0.1:5174") {
          res.writeHead(403).end();
          return;
        }
        try {
          const url = new URL(req.url, origin);
          if (url.pathname === "/collection") {
            res.setHeader("Content-Type", "application/json");
            res.end(snapshot);
            return;
          }
          const name = url.searchParams.get("name");
          const key = index.get(name);
          if (!key || !allowed.has(name)) throw new Error("Unknown media");
          const type = new Map([["mp3","audio/mpeg"],["jpg","image/jpeg"],["webp","image/webp"],["png","image/png"]]);
          res.setHeader("Content-Type", type.get(name.split(".").pop()) ?? "application/octet-stream");
          res.end(await read(key));
        } catch {
          res.writeHead(404).end();
        }
      });
    },
  }],
});
await server.listen();
server.printUrls();
