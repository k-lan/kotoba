import { fsrs, type Card, type Grade } from "ts-fsrs";
import { active, dayStart, settle } from "./daily.ts";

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

function summaryQuery(db: D1Database, now:number, countDue:boolean) {
  const start = dayStart(now);
  return db.prepare(`SELECT
    (SELECT min(due_ms) FROM schedules WHERE ${active()} AND due_ms>?) wake,
    (SELECT count(*) FROM reviews WHERE reviewed_ms>=? AND json_extract(event_json,'$.undone') IS NULL) reviewed
    ${countDue ? ", (SELECT count(*) FROM schedules WHERE " + active() + " AND due_ms<=?) due" : ""}`)
    .bind(now,start,...(countDue ? [now] : []));
}

export async function home(db: D1Database) {
  const now = Date.now();
  const { wake } = await settle(db, now);
  const summary = await summaryQuery(db, now, true).first<{ wake: number | null }>();
  return Response.json({ ...summary, wake: earlier(summary?.wake ?? null, wake) });
}

function earlier(first: number | null, second: number | null) {
  return first && second ? Math.min(first, second) : first ?? second;
}

function spread<T extends { row: Row; fresh: boolean }>(ranked: T[], from: number) {
  const fresh = ranked.filter(item => item.fresh).values();
  const others = ranked.filter(item => !item.fresh).values();
  return ranked.flatMap((_, i) => {
    const [first, second] = (from + i) % 4 === 3 ? [fresh, others] : [others, fresh];
    const next = first.next();
    const { value } = next.done ? second.next() : next;
    return value ? [value] : [];
  });
}

async function queue(db: D1Database, scheduler: Awaited<ReturnType<typeof model>>) {
  const now = new Date();
  const { slots, wake, celebrate } = await settle(db, +now);
  const [rows, totals] = await db.batch<Row | {wake:number|null;reviewed:number}>([
    db.prepare("SELECT * FROM schedules WHERE " + active() + " AND due_ms<=? ORDER BY due_ms,card_id").bind(+now),
    summaryQuery(db,+now,false),
  ]);
  const summary = totals?.results[0];
  if (!summary || !("reviewed" in summary)) throw new Error("Missing totals");
  const scored: {row:Row;score:number;fresh:boolean}[] = [];
  for (const row of rows?.results ?? []) {
    if (!("card_id" in row)) continue;
    const card = state(row);
    const score = card.state === 2 ? scheduler.get_retrievability(card, now, false) : -1;
    scored.push({ row, score, fresh: card.state === 0 && row.card_id.startsWith("gen-") });
  }
  scored.sort((a,b) => a.score - b.score);
  const ranked = spread(scored, summary.reviewed + slots);
  const stats = { ...summary, due: ranked.length, wake: earlier(summary.wake, wake), ...(celebrate ? { celebrate } : {}) };
  const first = ranked[0]?.row;
  if (!first) return stats;
  const window = ranked.slice(0, 24);
  const { results } = await db.prepare(`SELECT c.id,c.sentence ja,c.target,c.definition,
    coalesce(c.audio_key,'') audio,coalesce(c.image_key,'') image,d.detail,a.analysis
    FROM cards c LEFT JOIN lookup_details d ON d.id=c.id LEFT JOIN live_contexts l ON l.card_id=c.id
    LEFT JOIN language_analysis a ON a.context_id=l.id WHERE c.id IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(window.map(({ row }) => row.card_id))).all<{ id: string }>();
  const notes = new Map(results.map(({ id, ...note }) => [id, note]));
  const grades: Grade[] = [1,2,3,4];
  const intervals = (row:Row) => grades.map(grade => +scheduler.next(state(row), now, grade).card.due - +now);
  const note = notes.get(first.card_id);
  const upcoming = window.slice(1).map(({ row }) => {
    const next = notes.get(row.card_id);
    if (!next) throw new Error("Missing card");
    return {...next,id:row.card_id,revision:row.revision,intervals:intervals(row)};
  });
  return {
    ...stats, note, upcoming, id:first.card_id, revision:first.revision,
    intervals: intervals(first),
  };
}

export async function today(db: D1Database) {
  return Response.json(await queue(db,await model(db)));
}

export async function stats(db: D1Database) {
  const start = Math.floor((Date.now()+18000000)/86400000)*86400000-18000000-6*86400000;
  const {results} = await db.prepare(`SELECT CAST((reviewed_ms-?)/86400000 AS INTEGER) AS day,count(*) AS total,sum(rating=1) AS again,
    sum(CASE WHEN duration>0 THEN min(duration,60000) ELSE 0 END) AS elapsed,
    count(CASE WHEN duration>0 THEN 1 END) AS timed
    FROM (SELECT reviewed_ms,rating,CAST(coalesce(event_json->>'$.elapsedMs',event_json->>'$.time') AS INTEGER) AS duration
    FROM reviews WHERE reviewed_ms>=? AND json_extract(event_json,'$.undone') IS NULL) GROUP BY day`)
    .bind(start,start).all<{day:number;total:number;again:number;elapsed:number;timed:number}>();
  return Response.json(Array.from({length:7}, (_,i) => {
    const row = results.find(day => day.day === i);
    const day = new Date(start+i*86400000+32400000).toISOString().slice(5,10);
    return {day,total:row?.total ?? 0,again:row?.again ?? 0,elapsed:row?.elapsed ?? 0,timed:row?.timed ?? 0};
  }));
}

export async function rate(db: D1Database, request: Request) {
  const { id, revision, rating, elapsedMs, evidence } = await request.json<{ id:string; revision:number; rating:Grade; elapsedMs?:number; evidence?:unknown }>();
  if (evidence !== undefined && JSON.stringify(evidence).length>8192) return new Response(null,{status:400});
  if (elapsedMs !== undefined && (!Number.isInteger(elapsedMs) || elapsedMs < 0 || elapsedMs > 60000))
    return new Response(null,{status:400});
  if (![1,2,3,4].includes(rating) || !Number.isInteger(revision)) return new Response(null,{status:400});
  const now = new Date();
  const row = await db.prepare("SELECT * FROM schedules WHERE card_id=? AND revision=? AND " + active() + " AND due_ms<=?")
    .bind(id,revision,+now).first<Row>();
  if (!row) return new Response(null,{status:409});
  const scheduler = await model(db);
  const before = state(row);
  const { card, log } = scheduler.next(before, now, rating);
  const eventId = crypto.randomUUID();
  const [event, changed] = await db.batch([
    db.prepare("INSERT INTO reviews(event_id,card_id,skill,reviewed_ms,rating,event_json) SELECT ?,card_id,skill,?,?,? FROM schedules WHERE card_id=? AND skill=? AND revision=? AND suspended=0")
      .bind(eventId,+now,rating,JSON.stringify({before,after:card,log,revision,elapsedMs,evidence}),id,row.skill,revision),
    db.prepare("UPDATE schedules SET due_ms=?,state_json=?,revision=revision+1 WHERE card_id=? AND skill=? AND revision=? AND suspended=0")
      .bind(+card.due,JSON.stringify(card),id,row.skill,revision),
  ]);
  if (!event?.meta.changes || !changed?.meta.changes) return new Response(null,{status:409});
  return Response.json({eventId, next:await queue(db,scheduler).catch(() => undefined)});
}

export async function undo(db: D1Database, request: Request) {
  const { eventId } = await request.json<{eventId:string}>();
  const event = await db.prepare("SELECT card_id,skill,event_json FROM reviews WHERE event_id=? AND seq=(SELECT max(seq) FROM reviews)")
    .bind(eventId).first<{card_id:string;skill:string;event_json:string}>();
  if (!event) return new Response(null,{status:409});
  const { before, revision, undone }: {before:Card;revision:number;undone?:string} = JSON.parse(event.event_json);
  if (undone || !Number.isInteger(revision)) return new Response(null,{status:409});
  const marker = crypto.randomUUID();
  const [, restored] = await db.batch([
    db.prepare(`UPDATE reviews SET event_json=json_set(event_json,'$.undone',?)
      WHERE event_id=? AND seq=(SELECT max(seq) FROM reviews) AND json_extract(event_json,'$.undone') IS NULL
      AND EXISTS (SELECT 1 FROM schedules WHERE card_id=? AND skill=? AND revision=? AND suspended=0)`)
      .bind(marker,eventId,event.card_id,event.skill,revision+1),
    db.prepare(`UPDATE schedules SET due_ms=?,state_json=?,revision=revision+1 WHERE card_id=? AND skill=?
      AND EXISTS (SELECT 1 FROM reviews WHERE event_id=? AND json_extract(event_json,'$.undone')=?)`)
      .bind(+new Date(before.due),JSON.stringify(before),event.card_id,event.skill,eventId,marker),
  ]);
  return new Response(null,{status:restored?.meta.changes ? 204 : 409});
}

interface Fields { ja:string; target:string; definition:string }

function valid(fields: Fields) {
  return fields && [fields.ja,fields.target,fields.definition].every(value =>
    typeof value === "string" && value.length <= 32000);
}

export async function edit(db: D1Database, request: Request) {
  const { id, before, after } = await request.json<{id:string;before:Fields;after:Fields}>();
  if (typeof id !== "string" || !valid(before) || !valid(after) || !after.ja.trim())
    return new Response(null,{status:400});
  const result = await db.prepare(`UPDATE cards SET sentence=?,target=?,definition=?
    WHERE id=? AND sentence=? AND target=? AND definition=?`)
    .bind(after.ja,after.target,after.definition,id,before.ja,before.target,before.definition).run();
  return new Response(null,{status:result.meta.changes ? 204 : 409});
}

export async function media(db: D1Database, bucket: R2Bucket, name: string) {
  const thumb = "thumb/" + name + ".webp";
  const entry = await db.prepare("SELECT name,pack,start,bytes FROM media WHERE name IN (?,?) ORDER BY name=? DESC LIMIT 1")
    .bind(name,thumb,thumb).first<{name:string;pack:string;start:number;bytes:number}>();
  const types = new Map([["mp3","audio/mpeg"],["webm","audio/webm"],["jpg","image/jpeg"],["png","image/png"],["webp","image/webp"]]);
  const type = types.get(entry?.name.split(".").pop() ?? "");
  if (!entry || !type) return new Response(null,{status:404});
  const file = await bucket.get("v1/"+entry.pack,{range:{offset:entry.start,length:entry.bytes}});
  if (!file) return new Response(null,{status:503});
  return new Response(file.body,{headers:{"Content-Type":type,"Content-Length":String(entry.bytes)}});
}

export async function forecasts(db:D1Database,wordId:string){
  const {results}=await db.prepare(`SELECT s.* FROM word_contexts w
    JOIN live_contexts c ON c.id=w.context_id JOIN schedules s ON s.card_id=c.card_id
    WHERE w.word_id=? AND w.position=-1 AND ${active("s")} ORDER BY s.due_ms LIMIT 10`).bind(wordId).all<Row>();
  if(!results.length)return [];
  const scheduler=await model(db);
  const now=new Date();
  return results.flatMap(row=>{
    const card=state(row);
    if(!card.last_review||card.state!==2)return [];
    return [{skill:row.skill,due:row.due_ms,recall:Math.round(scheduler.get_retrievability(card,now,false)*100)}];
  });
}
