import { kana, maxCardBytes, maxClipMs, undoWindowMs, type Creation, type SaveResult, type SavedCard, type CardPage } from "../src/contracts.ts";
import { createEmptyCard } from "ts-fsrs";
import { active } from "./daily.ts";
import { digest, empty, mediaTypes, oversized } from "./reply.ts";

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

const validSource = (source: string) => source === "mkv" || /^(?:youtube:[\w-]{11}|netflix:\d{5,12})$/.test(source);

export async function savedCards(db: D1Database, url: URL) {
  const cursor = Number(url.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(cursor) || cursor < 1) return empty(400);
  const { results } = await db.prepare(`SELECT c.rowid position,c.id,c.sentence ja,c.target,c.definition,
      c.audio_key audio,c.image_key image,c.created_ms created,x.source,x.raw->>'$.startMs' startMs
    FROM cards c JOIN contexts x ON x.id=c.id AND x.card_id=c.id
    WHERE c.rowid<? AND c.id GLOB 'mine-*'
      AND NOT EXISTS (SELECT 1 FROM observations WHERE kind='cardDeleted' AND payload->>'$.card'=c.id)
    ORDER BY c.rowid DESC LIMIT 21`).bind(cursor).all<SavedCard & { position: number }>();
  const items = results.slice(0, 20).map(({ position, ...card }) => card);
  const next = results.length > items.length ? results[19]?.position ?? null : null;
  return Response.json({ items, next } satisfies CardPage);
}

export async function dictionaryTarget(target: string, assets: Fetcher, url: string) {
  const key = kana(target);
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

export const studying = "SELECT k.target FROM cards k JOIN schedules q ON q.card_id=k.id WHERE k.id GLOB 'mine-*' AND q.suspended=0";

async function targetReading(target: string, assets: Fetcher | undefined, url: string) {
  if (!assets || !target || target.length > 100) return "";
  const match = await dictionaryTarget(target, assets, url).catch(() => undefined);
  return match?.hit[2] ?? "";
}

async function dictionaryMeaning(target: string, assets: Fetcher, url: string) {
  try {
    const response = await assets.fetch(new URL("/assets/dict/" + target.charCodeAt(0) % 128 + ".json", url));
    if (!response.ok) return "";
    const { words } = await response.json<{ words: Record<string, [reading: string, meaning: string]> }>();
    const entry = Object.hasOwn(words, target) ? words[target] : undefined;
    if (!entry) return "";
    const [reading, meaning] = entry;
    return (kana(reading) === kana(target) ? "" : reading + "\n") + meaning;
  } catch {
    return "";
  }
}

type Card = { ja: string; target: string; definition: string; audio?: string; image?: string };

export function cardRows(db: D1Database, id: string, card: Card, skill: string, source: string, metadata: object, suspended = 0) {
  const now = new Date();
  return [
    db.prepare("INSERT INTO cards(id,sentence,target,definition,audio_key,image_key,created_ms) VALUES(?,?,?,?,?,?,?)")
      .bind(id, card.ja, card.target, card.definition, card.audio ?? null, card.image ?? null, +now),
    db.prepare("INSERT INTO schedules(card_id,skill,due_ms,state_json,suspended) VALUES(?,?,?,?,?)")
      .bind(id, skill, +now, JSON.stringify(createEmptyCard(now)), suspended),
    db.prepare("UPDATE contexts SET source=?,raw=json_patch(raw,?) WHERE id=? AND card_id=?")
      .bind(source, JSON.stringify(metadata), id, id),
  ];
}

export async function create(db: D1Database, bucket: R2Bucket, request: Request, assets?: Fetcher) {
  const length = Number(request.headers.get("Content-Length"));
  if (!(length > 0 && length <= maxCardBytes)) return empty(413);
  const form = await request.formData();
  const field = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
  };
  const ja = field("ja");
  const target = field("target");
  const written = field("definition");
  if (!ja || [ja, target, written].some(value => value.length > 32000))
    return empty(400);

  const source = field("source");
  const start = Number(form.get("startMs") ?? NaN);
  const end = Number(form.get("endMs") ?? NaN);
  const frame = Number(form.get("frameMs") ?? NaN);
  if (source && (!validSource(source) || ![start, end, frame].every(Number.isSafeInteger) ||
    !(0 <= start && start <= frame && frame < end && end - start <= maxClipMs)))
    return empty(400);

  const files: File[] = [];
  for (const key of ["audio", "image"]) {
    const file = form.get(key);
    if (file === null) continue;
    if (typeof file === "string" || !file.size || !file.type.startsWith(key + "/") || !mediaTypes.has(file.type))
      return empty(415);
    files.push(file);
  }
  const pack = await new Blob(files).arrayBuffer();
  const identity = [ja, target, files.map(f => [f.type, f.size]), await digest(pack)];
  const id = "mine-" + await digest(JSON.stringify(identity));
  const existing = db.prepare("SELECT id FROM cards WHERE id=?").bind(id);
  await cleanupMedia(db, bucket);
  if (await existing.first()) return Response.json({ added: false });

  const quick = target && target.length <= 100 && field("checkTarget") === "1" ? assets : undefined;
  if (quick) {
    const existing = await existingTarget(db, target, quick, request.url);
    if (existing) return Response.json({ added: false, existingTarget: existing } satisfies SaveResult);
  }

  const reading = await targetReading(target, assets, request.url);
  const definition = written || (quick ? await dictionaryMeaning(target, quick, request.url) : "");
  const { results: marked } = await db.prepare(`SELECT m.word_id id FROM word_marks m JOIN vocabulary v ON v.id=m.word_id
    WHERE v.term=? AND m.status='UNKNOWN'`).bind(target).all<{ id: string }>();
  const raised = marked.map(row => row.id);
  const token = crypto.randomUUID();
  const packKey = "mining/" + token;
  const names: { audio?: string; image?: string } = {};
  let offset = 0;
  const media = files.map(file => {
    const name = id + "." + mediaTypes.get(file.type);
    names[file.type.startsWith("audio/") ? "audio" : "image"] = name;
    const row = db.prepare("INSERT INTO media(name,pack,start,bytes) VALUES(?,?,?,?)")
      .bind(name, packKey, offset, file.size);
    offset += file.size;
    return row;
  });
  const metadata = {
    token,
    ...(source && { startMs: start, endMs: end, frameMs: frame }),
    ...(raised.length && { raised }),
  };
  if (pack.byteLength) await bucket.put("v1/" + packKey, pack);
  try {
    await db.batch([
      ...cardRows(db, id, { ja, target, definition, ...names }, files.length ? "listening" : "reading", source || "card", metadata),
      ...media,
      db.prepare(`INSERT OR IGNORE INTO vocabulary(id,term,reading,source_status)
        SELECT DISTINCT 'mined:'||lemma,lemma,CASE lemma WHEN ? THEN ? ELSE '' END,'UNKNOWN'
        FROM mined_terms WHERE lemma IN (${studying})`).bind(target, reading),
      db.prepare("UPDATE word_marks SET status='DECK' WHERE status='UNKNOWN' AND word_id IN (SELECT value FROM json_each(?))")
        .bind(JSON.stringify(raised)),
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
  if (oversized(request, 512)) return empty(413);
  const body = await request.json<Partial<Creation>>().catch(() => null);
  if (typeof body?.receipt !== "string" || !/^mine-[a-f0-9]{64}\/[a-f0-9-]{36}$/.test(body.receipt) ||
    (body.source !== undefined && (typeof body.source !== "string" || !validSource(body.source))))
    return empty(400);
  const [id, token] = body.receipt.split("/");
  if (!id || !token) return empty(400);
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
    whenClaimed(`UPDATE word_marks SET status='UNKNOWN' WHERE status='DECK' AND word_id IN (
      SELECT r.value FROM contexts x,json_each(x.raw,'$.raised') r WHERE x.id=?)`, id),
    whenClaimed(`DELETE FROM vocabulary WHERE id=(SELECT 'mined:'||target FROM contexts WHERE id=?)
      AND NOT EXISTS (SELECT 1 FROM occurrences o WHERE o.lemma=term)
      AND NOT EXISTS (SELECT 1 FROM word_marks m WHERE m.word_id=vocabulary.id)
      AND NOT EXISTS (SELECT 1 FROM vocabulary_choices c WHERE c.word_id=vocabulary.id)`, id),
    whenClaimed("DELETE FROM schedules WHERE card_id=?", id),
    whenClaimed("DELETE FROM cards WHERE id=?", id),
    db.prepare("DELETE FROM contexts WHERE id=? AND card_id IS NULL AND raw->>'$.token'=?").bind(id, token),
  ]);
  await cleanupMedia(db, bucket);
  return empty(result?.meta.changes ? 204 : 409);
}
