import type { Card, Grade } from "ts-fsrs";
import type { CardFields } from "../src/contracts.ts";
import { advance, day, dayStart, isFirstDay, rank, readState, scheduler, type Scheduled, type Scheduler } from "../src/features/study/shared.ts";
import { active, settle } from "./daily.ts";
import { empty, mediaTypes } from "./reply.ts";

export type Row = Scheduled & { skill: string; revision: number };
export const rowFields = "card_id id,skill,revision,due_ms due,state_json state";

export async function model(db: D1Database) {
  const weights = await db.prepare("SELECT weights FROM fsrs_models WHERE version='FSRS-6' LIMIT 1").first<string>("weights");
  if (!weights) throw new Error("Missing model");
  return { weights, scheduler: scheduler(weights) };
}

type SavedNote = { id: string; ja: string; target: string; definition: string; audio: string; image: string; detail: string | null; analysis: string | null; written: number; first: number | null };

export async function notes(db: D1Database, ids: string[]) {
  const { results } = await db.prepare(`SELECT c.id,c.sentence ja,c.target,c.definition,
    coalesce(c.audio_key,'') audio,coalesce(c.image_key,'') image,d.detail,a.analysis,
    EXISTS(SELECT 1 FROM observations o,json_each(o.payload,'$.written') w WHERE o.id='generatedOrder' AND w.value=c.id) written,
    (SELECT min(r.reviewed_ms) FROM reviews r WHERE r.card_id=c.id AND r.event_json->>'$.undone' IS NULL) first
    FROM cards c LEFT JOIN lookup_details d ON d.id=c.id LEFT JOIN live_contexts l ON l.card_id=c.id
    LEFT JOIN language_analysis a ON a.context_id=l.id WHERE c.id IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(ids)).all<SavedNote>();
  return new Map(results.map(({ id, ...note }) => [id, note]));
}

export function summaryQuery(db: D1Database, now:number) {
  return db.prepare(`SELECT
    (SELECT min(due_ms) FROM schedules WHERE ${active()} AND due_ms>?) wake,
    (SELECT count(*) FROM reviews WHERE reviewed_ms>=? AND json_extract(event_json,'$.undone') IS NULL) reviewed`).bind(now,dayStart(now));
}

function earlier(first: number | null, second: number | null) {
  return first && second ? Math.min(first, second) : first ?? second;
}

async function queue(db: D1Database, scheduler: Scheduler) {
  const now = Date.now();
  const { slots, wake, celebrate } = await settle(db, now);
  const [rows, totals] = await db.batch<Row | {wake:number|null;reviewed:number}>([
    db.prepare("SELECT " + rowFields + " FROM schedules WHERE " + active() + " AND due_ms<=? ORDER BY due_ms,card_id").bind(now),
    summaryQuery(db,now),
  ]);
  const summary = totals?.results[0];
  if (!summary || !("reviewed" in summary)) throw new Error("Missing totals");
  const due = (rows?.results ?? []).filter(row => "id" in row);
  const ranked = rank(scheduler, due, now, summary.reviewed + slots);
  const stats = { ...summary, due: ranked.length, wake: earlier(summary.wake, wake), ...(celebrate ? { celebrate } : {}) };
  const window = ranked.slice(0, 24);
  const saved = await notes(db, window.map(({ id }) => id));
  const grades: Grade[] = [1,2,3,4];
  const [first, ...upcoming] = window.map(row => {
    const note = saved.get(row.id);
    if (!note) throw new Error("Missing card");
    const { first, ...fields } = note;
    return {
      id: row.id, revision: row.revision, note: { ...fields, firstDay: Number(isFirstDay(first, now)) },
      intervals: grades.map(grade => +advance(scheduler, row, now, grade).after.due - now),
    };
  });
  if (!first) return stats;
  return { ...stats, ...first, upcoming: upcoming.map(({ note, ...card }) => ({ ...note, ...card })) };
}

export async function today(db: D1Database) {
  return Response.json(await queue(db,(await model(db)).scheduler));
}

export async function stats(db: D1Database) {
  const start = dayStart(Date.now())-6*day;
  type Reviewed = {day:number;total:number;again:number;elapsed:number;timed:number};
  type Studied = {day:number;watching:number|null;mining:number|null;dictionary:number|null};
  const [reviews, activity] = await db.batch<Reviewed | Studied>([
    db.prepare(`SELECT CAST((reviewed_ms-?)/86400000 AS INTEGER) AS day,count(*) AS total,sum(rating=1) AS again,
      sum(CASE WHEN duration>0 THEN min(duration,60000) ELSE 0 END) AS elapsed,
      count(CASE WHEN duration>0 THEN 1 END) AS timed
      FROM (SELECT reviewed_ms,rating,CAST(coalesce(event_json->>'$.elapsedMs',event_json->>'$.time') AS INTEGER) AS duration
      FROM reviews WHERE reviewed_ms>=? AND json_extract(event_json,'$.undone') IS NULL) GROUP BY day`).bind(start,start),
    db.prepare(`SELECT CAST((at_ms-?)/86400000 AS INTEGER) AS day,sum(CASE WHEN activity='watching' THEN ms END) AS watching,
      sum(CASE WHEN activity='mining' THEN ms END) AS mining,sum(CASE WHEN kind='dictionaryTime' THEN ms END) AS dictionary
      FROM (SELECT at_ms,kind,CASE kind WHEN 'time' THEN payload->>'$.activity' END AS activity,
        max(0,min(CAST(payload->>'$.durationMs' AS INTEGER),CASE kind WHEN 'time' THEN 120000 ELSE 300000 END)) AS ms
      FROM observations WHERE kind IN ('time','dictionaryTime') AND at_ms>=?) GROUP BY day`).bind(start,start),
  ]);
  return Response.json(Array.from({length:7}, (_,i) => {
    const date = new Date(start+i*day+32400000).toISOString().slice(5,10);
    const empty = {total:0,again:0,elapsed:0,timed:0,watching:0,mining:0,dictionary:0};
    const reviewed = reviews?.results.find(row => row.day === i);
    const studied = activity?.results.find(row => row.day === i);
    const times = studied && "watching" in studied
      ? {watching:studied.watching ?? 0,mining:studied.mining ?? 0,dictionary:studied.dictionary ?? 0} : {};
    return {...empty,...reviewed,...times,day:date};
  }));
}

export async function rate(db: D1Database, request: Request) {
  const { id, revision, rating, elapsedMs, evidence } = await request.json<{ id:string; revision:number; rating:Grade; elapsedMs?:number; evidence?:unknown }>();
  if (evidence !== undefined && JSON.stringify(evidence).length>8192) return empty(400);
  if (elapsedMs !== undefined && (!Number.isInteger(elapsedMs) || elapsedMs < 0 || elapsedMs > 60000))
    return empty(400);
  if (![1,2,3,4].includes(rating) || !Number.isInteger(revision)) return empty(400);
  const now = Date.now();
  const row = await db.prepare("SELECT " + rowFields + " FROM schedules WHERE card_id=? AND revision=? AND " + active() + " AND due_ms<=?")
    .bind(id,revision,now).first<Row>();
  if (!row) return empty(409);
  const { scheduler } = await model(db);
  const eventId = crypto.randomUUID();
  if (!await record(db, scheduler, row, { eventId, at: now, rating, elapsedMs, evidence })) return empty(409);
  return Response.json({eventId, next:await queue(db,scheduler).catch(() => undefined)});
}

type Review = { eventId: string; at: number; rating: Grade; elapsedMs?: number | undefined; evidence?: unknown };

export async function record(db: D1Database, scheduler: Scheduler, row: Row, { eventId, at, rating, elapsedMs, evidence }: Review) {
  const { before, after, log } = advance(scheduler, row, at, rating);
  const { id, skill, revision } = row;
  const [event, changed] = await db.batch([
    db.prepare("INSERT INTO reviews(event_id,card_id,skill,reviewed_ms,rating,event_json) SELECT ?,card_id,skill,?,?,? FROM schedules WHERE card_id=? AND skill=? AND revision=? AND suspended=0")
      .bind(eventId,at,rating,JSON.stringify({before,after,log,revision,elapsedMs,evidence}),id,skill,revision),
    db.prepare("UPDATE schedules SET due_ms=?,state_json=?,revision=revision+1 WHERE card_id=? AND skill=? AND revision=? AND suspended=0")
      .bind(+after.due,JSON.stringify(after),id,skill,revision),
  ]);
  return !!event?.meta.changes && !!changed?.meta.changes;
}

export async function undo(db: D1Database, request: Request) {
  const { eventId } = await request.json<{eventId:string}>();
  return empty(await revert(db, eventId) ? 204 : 409);
}

export async function revert(db: D1Database, eventId: string) {
  const event = await db.prepare("SELECT card_id,skill,event_json FROM reviews WHERE event_id=? AND seq=(SELECT max(seq) FROM reviews)")
    .bind(eventId).first<{card_id:string;skill:string;event_json:string}>();
  if (!event) return false;
  const { before, revision, undone }: {before:Card;revision:number;undone?:string} = JSON.parse(event.event_json);
  if (undone || !Number.isInteger(revision)) return false;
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
  return !!restored?.meta.changes;
}

function valid(fields: CardFields) {
  return fields && [fields.ja,fields.target,fields.definition].every(value =>
    typeof value === "string" && value.length <= 32000);
}

export async function edit(db: D1Database, request: Request) {
  const { id, before, after } = await request.json<{id:string;before:CardFields;after:CardFields}>();
  if (typeof id !== "string" || !valid(before) || !valid(after) || !after.ja.trim())
    return empty(400);
  const result = await db.prepare(`UPDATE cards SET sentence=?,target=?,definition=?
    WHERE id=? AND sentence=? AND target=? AND definition=?`)
    .bind(after.ja,after.target,after.definition,id,before.ja,before.target,before.definition).run();
  return empty(result.meta.changes ? 204 : 409);
}

export async function media(db: D1Database, bucket: R2Bucket, name: string) {
  const thumb = "thumb/" + name + ".webp";
  const entry = await db.prepare("SELECT name,pack,start,bytes FROM media WHERE name IN (?,?) ORDER BY name=? DESC LIMIT 1")
    .bind(name,thumb,thumb).first<{name:string;pack:string;start:number;bytes:number}>();
  const type = [...mediaTypes].find(([,ending]) => entry?.name.endsWith("."+ending))?.[0];
  if (!entry || !type) return empty(404);
  const file = await bucket.get("v1/"+entry.pack,{range:{offset:entry.start,length:entry.bytes}});
  if (!file) return empty(503);
  return new Response(file.body,{headers:{"Content-Type":type,"Content-Length":String(entry.bytes)}});
}

export async function forecasts(db:D1Database,wordId:string){
  const {results}=await db.prepare(`SELECT s.card_id id,s.skill,s.revision,s.due_ms due,s.state_json state FROM word_contexts w
    JOIN live_contexts c ON c.id=w.context_id JOIN schedules s ON s.card_id=c.card_id
    WHERE w.word_id=? AND w.position=-1 AND ${active("s")} ORDER BY s.due_ms LIMIT 10`).bind(wordId).all<Row>();
  if(!results.length)return [];
  const {scheduler}=await model(db);
  const now=new Date();
  return results.flatMap(row=>{
    const card=readState(row);
    if(!card.last_review||card.state!==2)return [];
    return [{skill:row.skill,due:row.due,recall:Math.round(scheduler.get_retrievability(card,now,false)*100)}];
  });
}
