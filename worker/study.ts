import { fsrs, type Card, type Grade } from "ts-fsrs";

interface Row {
  card_id: string;
  skill: string;
  revision: number;
  state_json: string;
  due_ms: number;
}

function state(row: Row): Card {
  const card: Card = JSON.parse(row.state_json);
  card.due = new Date(row.due_ms);
  if (card.last_review) card.last_review = new Date(card.last_review);
  return card;
}

async function model(db: D1Database) {
  const weights = await db.prepare("SELECT weights FROM fsrs_models WHERE version='FSRS-6' LIMIT 1").first<string>("weights");
  if (!weights) throw new Error("Missing model");
  return fsrs({ enable_fuzz: false, w: JSON.parse(weights) });
}

export async function today(db: D1Database) {
  const now = new Date();
  const start = Math.floor((+now+18000000)/86400000)*86400000-18000000;
  const scheduler = await model(db);
  const [rows, totals] = await db.batch<Row | {total:number;wake:number|null;reviewed:number}>([
    db.prepare("SELECT * FROM schedules WHERE suspended=0 AND due_ms<=? ORDER BY due_ms,card_id").bind(+now),
    db.prepare("SELECT count(*) total,min(CASE WHEN suspended=0 AND due_ms>? THEN due_ms END) wake,(SELECT count(*) FROM reviews WHERE reviewed_ms>=?) reviewed FROM schedules").bind(+now,start),
  ]);
  const summary = totals?.results[0];
  if (!summary || !("total" in summary)) throw new Error("Missing totals");
  let first: Row | undefined;
  let minimum = Infinity;
  for (const row of rows?.results ?? []) {
    if (!("card_id" in row)) continue;
    const card = state(row);
    const score = card.state === 2 ? scheduler.get_retrievability(card, now, false) : -1;
    if (score < minimum) {
      minimum = score;
      first = row;
    }
  }
  const stats = { ...summary, due: rows?.results.length ?? 0, available: 0 };
  if (!first) return Response.json(stats);
  const note = await db.prepare("SELECT sentence ja,target,definition,coalesce(audio_key,'') audio,coalesce(image_key,'') image FROM cards WHERE id=?").bind(first.card_id).first();
  const grades: Grade[] = [1,2,3,4];
  return Response.json({
    ...stats, note, id:first.card_id, revision:first.revision,
    intervals: grades.map(grade => +scheduler.next(state(first), now, grade).card.due - +now),
  });
}

export async function rate(db: D1Database, request: Request) {
  const { id, revision, rating } = await request.json<{ id:string; revision:number; rating:Grade }>();
  if (![1,2,3,4].includes(rating) || !Number.isInteger(revision)) return new Response(null,{status:400});
  const now = new Date();
  const row = await db.prepare("SELECT * FROM schedules WHERE card_id=? AND revision=? AND suspended=0 AND due_ms<=?")
    .bind(id,revision,+now).first<Row>();
  if (!row) return new Response(null,{status:409});
  const scheduler = await model(db);
  const before = state(row);
  const { card, log } = scheduler.next(before, now, rating);
  const [event, changed] = await db.batch([
    db.prepare("INSERT INTO reviews(event_id,card_id,skill,reviewed_ms,rating,event_json) SELECT ?,card_id,skill,?,?,? FROM schedules WHERE card_id=? AND skill=? AND revision=? AND suspended=0")
      .bind(crypto.randomUUID(),+now,rating,JSON.stringify({before,after:card,log}),id,row.skill,revision),
    db.prepare("UPDATE schedules SET due_ms=?,state_json=?,revision=revision+1 WHERE card_id=? AND skill=? AND revision=? AND suspended=0")
      .bind(+card.due,JSON.stringify(card),id,row.skill,revision),
  ]);
  return new Response(null,{status:event?.meta.changes && changed?.meta.changes ? 204 : 409});
}

export async function media(db: D1Database, bucket: R2Bucket, name: string) {
  const entry = await db.prepare("SELECT pack,start,bytes FROM media WHERE name=?").bind(name)
    .first<{pack:string;start:number;bytes:number}>();
  const types = new Map([["mp3","audio/mpeg"],["jpg","image/jpeg"],["png","image/png"],["webp","image/webp"]]);
  const type = types.get(name.split(".").pop() ?? "");
  if (!entry || !type) return new Response(null,{status:404});
  const file = await bucket.get("v1/"+entry.pack,{range:{offset:entry.start,length:entry.bytes}});
  if (!file) return new Response(null,{status:503});
  return new Response(file.body,{headers:{"Content-Type":type,"Content-Length":String(entry.bytes)}});
}
