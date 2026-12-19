import { DatabaseSync } from "node:sqlite";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createZstdDecompress } from "node:zlib";
import { promisify } from "node:util";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sourcePath, requireArchive } from "./sources.mjs";
import yauzl from "yauzl";

const metadata = new WeakMap();

export function* tableRows(db, table) {
  const cache = metadata.get(db);
  if (cache?.has(table)) {
    yield* cache.get(table);
    return;
  }
  let stmt;
  try {
    stmt = db.prepare("SELECT * FROM " + table + " NOT INDEXED");
  } catch (error) {
    if (!cache || !/unicase|no query solution/.test(error.message)) throw error;
    const script = fileURLToPath(new URL("./anki-table.py", import.meta.url));
    const output = execFileSync("python3", [script, db.location(), table], {
      encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
    });
    const rows = output.trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
    cache.set(table, rows);
    yield* rows;
    return;
  }
  stmt.setReadBigInts(true);
  yield* stmt.iterate();
}

function models(db) {
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name));
  if (!tables.has("notetypes")) {
    const legacy = JSON.parse(db.prepare("SELECT models FROM col").get().models);
    return Object.values(legacy).map(m => ({
      id: m.id, name: m.name, fields: m.flds.map(f => f.name), templates: m.tmpls.map(t => t.name),
    }));
  }
  const columns = (table, id) => Array.from(tableRows(db, table))
    .filter(row => Number(row.ntid) === id)
    .sort((a,b) => Number(a.ord) - Number(b.ord))
    .map(row => row.name);
  return db.prepare("SELECT id,name FROM notetypes").all().map(m => ({
    ...m, fields: columns("fields", m.id), templates: columns("templates", m.id),
  }));
}

export function profile(db) {
  const types = new Map(models(db).map(m => [m.id, {
    ...m, primaryMedia: { both: 0, sentenceAudioOnly: 0, screenshotOnly: 0, neither: 0 },
    notes: 0, populated: m.fields.map(() => 0), variants: new Map(),
  }]));
  const counts = new Map();
  for (const row of db.prepare("SELECT nid,ord,count(*) AS n FROM cards GROUP BY nid,ord").iterate()) {
    if (!counts.has(row.nid)) counts.set(row.nid, []);
    counts.get(row.nid).push(row);
  }
  for (const note of db.prepare("SELECT id,mid,flds FROM notes").iterate()) {
    const model = types.get(note.mid);
    if (!model) throw new Error("Unknown note type");
    model.notes++;
    const values = note.flds.split("\x1f");
    const audio = [], image = [], text = [];
    values.forEach((v, i) => {
      const field = model.fields[i] ?? String(i);
      if (v.trim()) model.populated[i]++;
      if (/\[sound:|<audio\b/i.test(v)) audio.push(field);
      if (/<img\b/i.test(v)) image.push(field);
      if (v.replace(/<[^>]*>|\[sound:[^\]]*\]|&nbsp;/gi, "").trim()) text.push(field);
    });
    const kind = audio.length ? image.length ? "audio + image" : "audio"
      : image.length ? "image" : text.length ? "text only" : "empty";
    for (const { ord, n } of counts.get(note.id) ?? []) {
      const sentence = audio.includes("Sentence Audio");
      const screenshot = image.includes("Screenshot");
      const group = sentence ? (screenshot ? "both" : "sentenceAudioOnly")
        : (screenshot ? "screenshotOnly" : "neither");
      model.primaryMedia[group] += n;
      const key = JSON.stringify({ template: model.templates[ord] ?? ord, kind, audio, image, text });
      model.variants.set(key, (model.variants.get(key) ?? 0) + n);
    }
  }
  const count = (name) => db.prepare("SELECT COUNT(*) AS n FROM " + name).get().n;
  return {
    notes: count("notes"), cards: count("cards"), reviews: count("revlog"),
    types: Array.from(types.values(), m => ({
      name: m.name, notes: m.notes, fields: m.fields.map((name, i) => ({ name, populated: m.populated[i] })),
      templates: m.templates, primaryMedia: m.primaryMedia,
      variants: Array.from(m.variants, ([key, cards]) => ({ ...JSON.parse(key), cards }))
        .sort((a,b) => b.cards - a.cards),
    })),
  };
}

async function extract(path, target) {
  const zip = await promisify(yauzl.open)(path, { lazyEntries: true, autoClose: false });
  try {
    const names = ["collection.anki21b", "collection.anki21", "collection.anki2"];
    const entries = new Map();
    let mediaFiles = 0, mediaBytes = 0;
    await new Promise((resolve, reject) => {
      zip.on("error", reject).on("end", resolve).on("entry", entry => {
        if (names.includes(entry.fileName)) entries.set(entry.fileName, entry);
        if (/^\d+$/.test(entry.fileName)) {
          mediaFiles++;
          mediaBytes += entry.compressedSize;
        }
        zip.readEntry();
      });
      zip.readEntry();
    });
    const member = names.find(n => entries.has(n));
    if (!member) throw new Error("No Anki collection in this archive");
    const stream = await promisify(zip.openReadStream.bind(zip))(entries.get(member));
    const transforms = member.endsWith("21b") ? [createZstdDecompress()] : [];
    await pipeline(stream, ...transforms, async function* (chunks) {
      let bytes = 0;
      for await (const chunk of chunks) {
        bytes += chunk.length;
        if (bytes > 1024 ** 3) throw new Error("Collection database exceeds 1 GiB");
        yield chunk;
      }
    }, createWriteStream(target, { flags: "wx", mode: 0o600 }));
    return { member, mediaFiles, mediaBytes };
  } finally {
    zip.close();
  }
}

export async function inspect(path, callback = profile) {
  await requireArchive(path);
  const dir = await mkdtemp(join(tmpdir(), "kotoba-"));
  try {
    const target = join(dir, "collection.sqlite");
    const info = await extract(path, target);
    const db = new DatabaseSync(target, { readOnly: true });
    metadata.set(db, new Map());
    try {
      db.exec("PRAGMA trusted_schema=OFF");
      return { archiveBytes: (await stat(path)).size, ...info, ...await callback(db) };
    } finally {
      db.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = process.argv[2] ?? sourcePath("anki");
  console.log(JSON.stringify(await inspect(path), null, 2));
}
