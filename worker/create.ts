import { maxCardBytes, maxClipMs, undoWindowMs, type Creation, type SaveResult, type SavedCard, type CardPage } from "../src/contracts.ts";
import { createEmptyCard } from "ts-fsrs";
import { active } from "./daily.ts";

const types = new Map([
  ["audio/mpeg", "mp3"], ["audio/webm", "webm"], ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"],
]);

async function digest(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, "0")).join("");
}

async function cleanupMedia(db: D1Database, bucket: R2Bucket) {
  try {
    const { results } = await db.prepare("SELECT pack FROM pending_media_deletes ORDER BY rowid LIMIT 10").all<{ pack: string }>();
    await Promise.all(results.map(async ({ pack }) => {
      await bucket.delete("v1/" + pack);
      await db.prepare("DELETE FROM pending_media_deletes WHERE pack=?").bind(pack).run();
    }));
  } catch {
    console.warn("Media cleanup deferred until the next save or undo");
  }
}

const validSource = (source: string) => source === "mkv" || /^youtube:[\w-]{11}$/.test(source);

export async function savedCards(db: D1Database, url: URL) {
  const cursor = Number(url.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(cursor) || cursor < 1) return new Response(null, { status: 400 });
  const { results } = await db.prepare(`SELECT c.rowid position,c.id,c.sentence ja,c.target,c.definition,
      c.audio_key audio,c.image_key image,c.created_ms created,x.source,x.raw->>'$.startMs' startMs
    FROM cards c JOIN contexts x ON x.id=c.id AND x.card_id=c.id
    WHERE c.rowid<? AND c.id GLOB 'mine-*'
    ORDER BY c.rowid DESC LIMIT 21`).bind(cursor).all<SavedCard & { position: number }>();
  const items = results.slice(0, 20).map(({ position, ...card }) => card);
  const next = results.length > items.length ? results[19]?.position ?? null : null;
  return Response.json({ items, next } satisfies CardPage);
}

export async function dictionaryTarget(target: string, assets: Fetcher, url: string) {
  const key = target.normalize("NFKC").replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));
  type Headword = [number, string, string, string[]];
  async function load(page: number) {
    const response = await assets.fetch(new URL("/assets/heads/" + page + ".json", url));
    if (!response.ok) throw new Error("Dictionary unavailable");
    return (await response.json<{ entries: Headword[] }>()).entries;
  }
  const page = key.charCodeAt(0) % 256;
  const entries = await load(page);
  const matches = entries.filter(([,written,reading,forms]) => written === target || reading === key || forms.includes(target));
  const hit = matches[0];
  if (matches.length !== 1 || !hit) return;
  return { hit, entries, load, page };
}

async function existingTarget(db: D1Database, target: string, assets: Fetcher, url: string) {
  const match = await dictionaryTarget(target, assets, url);
  if (!match) return;
  const { hit, page, entries, load } = match;
  const [id,,reading,forms] = hit;
  const kanaPage = reading.charCodeAt(0) % 256;
  const siblings = (kanaPage === page ? entries : await load(kanaPage)).filter(row => row[2] === reading && row[0] !== id);
  const spellings = new Set([target, ...forms.filter(form => !siblings.some(row => row[3].includes(form)))]);
  if (!siblings.length) spellings.add(reading);
  return db.prepare(`SELECT o.lemma FROM occurrences o JOIN live_contexts c ON c.id=o.context_id
    JOIN schedules s ON s.card_id=c.card_id
    WHERE o.position=-1 AND ${active("s")} AND NOT (s.card_id GLOB 'gen-*' AND s.revision=0) AND o.lemma IN (SELECT value FROM json_each(?))
      AND (o.reading='' OR o.reading=?) LIMIT 1`).bind(JSON.stringify([...spellings]),reading).first<string>("lemma");
}

export async function create(db: D1Database, bucket: R2Bucket, request: Request, assets?: Fetcher) {
  const length = Number(request.headers.get("Content-Length"));
  if (!(length > 0 && length <= maxCardBytes)) return new Response(null, { status: 413 });
  const form = await request.formData();
  const field = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
  };
  const ja = field("ja");
  const target = field("target");
  const definition = field("definition");
  if (!ja || [ja, target, definition].some(value => value.length > 32000))
    return new Response(null, { status: 400 });

  const source = field("source");
  const start = Number(form.get("startMs") ?? NaN);
  const end = Number(form.get("endMs") ?? NaN);
  const frame = Number(form.get("frameMs") ?? NaN);
  if (source && (!validSource(source) || ![start, end, frame].every(Number.isSafeInteger) ||
    !(0 <= start && start <= frame && frame < end && end - start <= maxClipMs)))
    return new Response(null, { status: 400 });

  const files: File[] = [];
  for (const key of ["audio", "image"]) {
    const file = form.get(key);
    if (file === null) continue;
    if (typeof file === "string" || !file.size || !file.type.startsWith(key + "/") || !types.has(file.type))
      return new Response(null, { status: 415 });
    files.push(file);
  }
  const pack = await new Blob(files).arrayBuffer();
  const identity = [ja, target, files.map(f => [f.type, f.size]), await digest(pack)];
  const id = "mine-" + await digest(new TextEncoder().encode(JSON.stringify(identity)).buffer);
  const existing = db.prepare("SELECT id FROM cards WHERE id=?").bind(id);
  await cleanupMedia(db, bucket);
  if (await existing.first()) return Response.json({ added: false });

  if (assets && target && target.length <= 100 && field("checkTarget") === "1") {
    const existing = await existingTarget(db, target, assets, request.url);
    if (existing) return Response.json({ added: false, existingTarget: existing } satisfies SaveResult);
  }

  const now = new Date();
  const token = crypto.randomUUID();
  const packKey = "mining/" + token;
  const names: { audio?: string; image?: string } = {};
  let offset = 0;
  const media = files.map(file => {
    const name = id + "." + types.get(file.type);
    names[file.type.startsWith("audio/") ? "audio" : "image"] = name;
    const row = db.prepare("INSERT INTO media(name,pack,start,bytes) VALUES(?,?,?,?)")
      .bind(name, packKey, offset, file.size);
    offset += file.size;
    return row;
  });
  const metadata = source ? { token, startMs: start, endMs: end, frameMs: frame } : { token };
  if (pack.byteLength) await bucket.put("v1/" + packKey, pack);
  try {
    await db.batch([
      db.prepare("INSERT INTO cards(id,sentence,target,definition,audio_key,image_key,created_ms) VALUES(?,?,?,?,?,?,?)")
        .bind(id, ja, target, definition, names.audio ?? null, names.image ?? null, +now),
      db.prepare("INSERT INTO schedules(card_id,skill,due_ms,state_json) VALUES(?,?,?,?)")
        .bind(id, files.length ? "listening" : "reading", +now, JSON.stringify(createEmptyCard(now))),
      db.prepare("UPDATE contexts SET source=?,raw=json_patch(raw,?) WHERE id=? AND card_id=?")
        .bind(source || "card", JSON.stringify(metadata), id, id),
      ...media,
    ]);
    return Response.json({ added: true, receipt: id + "/" + token } satisfies SaveResult);
  } catch (error) {
    const saved = await existing.first();
    if (pack.byteLength) {
      const used = await db.prepare("SELECT pack FROM media WHERE name=?").bind(names.audio ?? names.image).first<string>("pack");
      if (used !== packKey) {
        await db.prepare("INSERT OR IGNORE INTO pending_media_deletes VALUES(?)").bind(packKey).run();
        await cleanupMedia(db, bucket);
      }
    }
    if (saved) return Response.json({ added: false });
    throw error;
  }
}

export async function undoCreation(db: D1Database, bucket: R2Bucket, request: Request) {
  if (Number(request.headers.get("Content-Length")) > 512) return new Response(null, { status: 413 });
  const body = await request.json<Partial<Creation>>().catch(() => null);
  if (typeof body?.receipt !== "string" || !/^mine-[a-f0-9]{64}\/[a-f0-9-]{36}$/.test(body.receipt) ||
    (body.source !== undefined && (typeof body.source !== "string" || !validSource(body.source))))
    return new Response(null, { status: 400 });
  const [id, token] = body.receipt.split("/");
  if (!id || !token) return new Response(null, { status: 400 });
  const claim = db.prepare(`UPDATE contexts SET card_id=NULL
    WHERE id=? AND card_id=? AND raw->>'$.token'=? AND source=? AND recorded_ms>=?
      AND NOT EXISTS (SELECT 1 FROM contexts WHERE card_id=? AND id<>?)
      AND NOT EXISTS (SELECT 1 FROM reviews WHERE card_id=?)
      AND EXISTS (SELECT 1 FROM schedules WHERE card_id=? AND revision=0 AND suspended=0)`)
    .bind(id, id, token, body.source ?? "card", Date.now() - undoWindowMs, id, id, id, id);
  const claimed = "SELECT 1 FROM contexts WHERE id=? AND card_id IS NULL AND raw->>'$.token'=?";
  const whenClaimed = (sql: string, ...keys: string[]) =>
    db.prepare(sql + " AND EXISTS (" + claimed + ")").bind(...keys, id, token);
  const pack = "mining/" + token;
  const media = "media WHERE pack=? AND name IN (SELECT audio FROM contexts WHERE id=? UNION SELECT image FROM contexts WHERE id=?)";
  const [result] = await db.batch([
    claim,
    whenClaimed("INSERT OR IGNORE INTO pending_media_deletes SELECT pack FROM " + media, pack, id, id),
    whenClaimed("DELETE FROM " + media, pack, id, id),
    whenClaimed("DELETE FROM occurrences WHERE context_id=?", id),
    whenClaimed("DELETE FROM schedules WHERE card_id=?", id),
    whenClaimed("DELETE FROM cards WHERE id=?", id),
    db.prepare("DELETE FROM contexts WHERE id=? AND card_id IS NULL AND raw->>'$.token'=?").bind(id, token),
  ]);
  await cleanupMedia(db, bucket);
  return new Response(null, { status: result?.meta.changes ? 204 : 409 });
}
