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
  const packKey = "mining/" + crypto.randomUUID();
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
  const context = source ? [db.prepare(
    "UPDATE contexts SET source=?,raw=json_set(raw,'$.startMs',?,'$.endMs',?,'$.frameMs',?) WHERE id=? AND card_id=?"
  ).bind(source, start, end, frame, id, id)] : [];
  if (pack.byteLength) await bucket.put("v1/" + packKey, pack);
  try {
    await db.batch([
      db.prepare("INSERT INTO cards(id,sentence,target,definition,audio_key,image_key,created_ms) VALUES(?,?,?,?,?,?,?)")
        .bind(id, ja, target, definition, names.audio ?? null, names.image ?? null, +now),
      db.prepare("INSERT INTO schedules(card_id,skill,due_ms,state_json) VALUES(?,?,?,?)")
        .bind(id, files.length ? "listening" : "reading", +now, JSON.stringify(createEmptyCard(now))),
      ...context,
      ...media,
    ]);
    return Response.json({ added: true });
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
