import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import { inspect, profile } from "./inspect.mjs";
import { parse } from "../src/features/vocabulary/parse.ts";

export const insert = `INSERT INTO source_rows(snapshot,kind,source_id,payload)
SELECT ?, json_extract(value,'$.kind'), json_extract(value,'$.id'), json_extract(value,'$.data')
FROM json_each(?) WHERE 1 ON CONFLICT(snapshot,kind,source_id) DO NOTHING`;

function encode(key, value) {
  if (value instanceof Uint8Array) return { base64: Buffer.from(value).toString("base64") };
  if (typeof value === "bigint") return String(value);
  return value;
}

export function* records(db) {
  const allowed = ["col", "notes", "cards", "revlog", "notetypes", "fields", "templates",
    "decks", "deck_config", "config", "tags", "graves"];
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t => t.name));
  for (const kind of allowed) {
    if (!tables.has(kind)) continue;
    const stmt = db.prepare("SELECT * FROM " + kind);
    stmt.setReadBigInts(true);
    let i = 0;
    for (const data of stmt.iterate()) {
      const id = data.id ?? (data.ntid !== undefined ? data.ntid + "/" + data.ord : i);
      yield { kind, id: String(id), data };
      i++;
    }
  }
}

export async function stage(source, snapshot, rows, query) {
  let count = 0, batch = [], bytes = 0;
  async function flush() {
    if (query && batch.length) await query(insert, [snapshot, "[" + batch.join(",") + "]"]);
    batch = [];
    bytes = 0;
  }
  for (const row of rows) {
    const json = JSON.stringify(row, encode);
    const size = Buffer.byteLength(json) + 1;
    if (size > 1500000) throw new Error("Oversized " + row.kind + " row. Inspect locally.");
    if (bytes + size > 400000 || batch.length >= 500) await flush();
    batch.push(json);
    bytes += size;
    count++;
  }
  await flush();
  if (query) {
    const [result] = await query("SELECT COUNT(*) AS n FROM source_rows WHERE snapshot=?", [snapshot]);
    if (result.n !== count) throw new Error("Incomplete staging. Check counts before migration.");
    await query("INSERT OR IGNORE INTO source_manifests(snapshot,source,row_count) VALUES(?,?,?)",
      [snapshot, source, String(count)]);
  }
  return count;
}

function client() {
  const { CLOUDFLARE_ACCOUNT_ID: account, KOTOBA_D1_ID: id, CLOUDFLARE_API_TOKEN: token } = process.env;
  if (!account || !id || !token) throw new Error("Set CLOUDFLARE_ACCOUNT_ID, KOTOBA_D1_ID and CLOUDFLARE_API_TOKEN locally.");
  const url = "https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(account) +
    "/d1/database/" + encodeURIComponent(id);
  async function request(body) {
    const response = await fetch(body ? url + "/query" : url, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) throw new Error("D1 HTTP " + response.status + ". Check permissions and database configuration.");
    const payload = await response.json();
    if (!payload.success) throw new Error("D1 request failed");
    return payload.result;
  }
  return async () => {
    if ((await request()).name !== "kotoba-dev") throw new Error("Expected kotoba-dev");
    return async (sql, params) => {
      const [result] = await request({ sql, params });
      if (!result?.success) throw new Error("D1 query failed");
      return result.results;
    };
  };
}

async function run() {
  const [source, ...args] = process.argv.slice(2);
  if (!["anki", "migaku"].includes(source)) throw new Error("Use anki or migaku, optional path, then optional --apply");
  const apply = args.includes("--apply");
  const path = args.find(a => !a.startsWith("--")) ?? (source === "anki"
    ? join(homedir(), "Documents/Skydive/naisu v2.apkg")
    : join(homedir(), "kotoba/private/migaku-vocabulary-starting-point-2026-12-19.json"));
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  const snapshot = hash.digest("hex");
  const query = apply ? await client()() : null;
  console.log(apply ? "Staging in kotoba-dev" : "Dry run · local only");
  if (source === "anki") {
    console.log(JSON.stringify(await inspect(path, async db => {
      const report = profile(db);
      const stagedRows = await stage(source, snapshot, records(db), query);
      return { ...report, stagedRows };
    }), null, 2));
  } else {
    const { rows, keys } = parse(await readFile(path, "utf8"));
    const stagedRows = await stage(source, snapshot,
      rows.map((data, i) => ({ kind: "WordList", id: String(i), data })), query);
    console.log({ stagedRows, keys });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await run();
