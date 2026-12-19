import { createEmptyCard } from "ts-fsrs";

const maxCardBytes = 8 * 1024 ** 2;

const types = new Map([
  ["audio/mpeg", "mp3"], ["audio/webm", "webm"], ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"],
]);

async function digest(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, "0")).join("");
}

export async function create(db: D1Database, bucket: R2Bucket, request: Request) {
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
  if (source && (!/^youtube:[\w-]{11}$/.test(source) || ![start, end, frame].every(Number.isSafeInteger) ||
    !(0 <= start && start <= frame && frame < end && end - start <= 60000)))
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
  if (await existing.first()) return Response.json({ added: false });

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
    return Response.json({ added: true, receipt: id + "/" + token });
  } catch (error) {
    const saved = await existing.first();
    if (pack.byteLength) {
      const used = await db.prepare("SELECT pack FROM media WHERE name=?").bind(names.audio ?? names.image).first<string>("pack");
      if (used !== packKey) await bucket.delete("v1/" + packKey);
    }
    if (saved) return Response.json({ added: false });
    throw error;
  }
}

export async function undoCreation(db: D1Database, bucket: R2Bucket, request: Request) {
  if (Number(request.headers.get("Content-Length")) > 512) return new Response(null, { status: 413 });
  const body = await request.json<{ receipt?: string; source?: string }>().catch(() => null);
  if (typeof body?.receipt !== "string" || !/^mine-[a-f0-9]{64}\/[a-f0-9-]{36}$/.test(body.receipt) ||
    (body.source !== undefined && (typeof body.source !== "string" || !/^youtube:[\w-]{11}$/.test(body.source))))
    return new Response(null, { status: 400 });
  const [id, token] = body.receipt.split("/");
  if (!id || !token) return new Response(null, { status: 400 });
  const claim = db.prepare(`UPDATE contexts SET card_id=NULL
    WHERE id=? AND card_id=? AND raw->>'$.token'=? AND source=? AND recorded_ms>=?
      AND NOT EXISTS (SELECT 1 FROM contexts WHERE card_id=? AND id<>?)
      AND NOT EXISTS (SELECT 1 FROM reviews WHERE card_id=?)
      AND EXISTS (SELECT 1 FROM schedules WHERE card_id=? AND revision=0 AND suspended=0)`)
    .bind(id, id, token, body.source ?? "card", Date.now() - 5 * 60_000, id, id, id, id);
  const claimed = "SELECT 1 FROM contexts WHERE id=? AND card_id IS NULL AND raw->>'$.token'=?";
  const remove = (sql: string, ...keys: string[]) =>
    db.prepare(sql + " AND EXISTS (" + claimed + ")").bind(...keys, id, token);
  const [, media, , , card] = await db.batch([
    claim,
    remove("DELETE FROM media WHERE pack=? AND name IN (SELECT audio FROM contexts WHERE id=? UNION SELECT image FROM contexts WHERE id=?)",
      "mining/" + token, id, id),
    remove("DELETE FROM occurrences WHERE context_id=?", id),
    remove("DELETE FROM schedules WHERE card_id=?", id),
    remove("DELETE FROM cards WHERE id=?", id),
    db.prepare("DELETE FROM contexts WHERE id=? AND card_id IS NULL AND raw->>'$.token'=?").bind(id, token),
  ]);
  if (!card?.meta.changes) return new Response(null, { status: 409 });
  if (media?.meta.changes) await bucket.delete("v1/mining/" + token);
  return new Response(null, { status: 204 });
}
