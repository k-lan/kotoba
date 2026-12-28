import { day, dayStart } from "../src/features/study/shared.ts";
import { pick } from "./order.ts";

export { day, dayStart };
export const ready = 50;
const budget = 45 * 60000;
const most = 30;
const typical = { review: 17000, fresh: 45000 };

const on = "coalesce((SELECT payload->>'$.on' FROM observations WHERE kind='generatedCards' ORDER BY rowid DESC LIMIT 1),0)";

export function active(schedule = "schedules") {
  return `${schedule}.suspended=0 AND (${schedule}.card_id NOT GLOB 'gen-*' OR ${on}=1)`;
}

export function shown(column: string) {
  return `(${column} IS NULL OR ${column} NOT GLOB 'gen-*' OR EXISTS (SELECT 1 FROM schedules g WHERE g.card_id=${column} AND ${active("g")}))`;
}

const wanted = (repeats: string) => `NOT EXISTS (SELECT 1 FROM vocabulary v LEFT JOIN word_marks m ON m.word_id=v.id LEFT JOIN vocabulary_choices x ON x.word_id=v.id
    WHERE v.term=c.target AND (upper(coalesce(m.status,v.source_status)) IN ('KNOWN','IGNORED') OR x.choice='exclude'))
  AND c.target NOT IN (SELECT o.target FROM cards o JOIN schedules q ON q.card_id=o.id WHERE q.suspended=0${repeats})
  AND NOT EXISTS (SELECT 1 FROM observations d WHERE d.kind='cardDeleted' AND d.payload->>'$.word'=c.target)`;
export const usable = "s.card_id GLOB 'gen-*' AND s.suspended=1 AND s.revision=0 AND " + wanted("");
const wantedActive = wanted(" GROUP BY o.target HAVING count(DISTINCT o.id)>1");

export const practiced = (event: string, attempt: string) =>
  `CASE ${event}event_json->>'$.evidence.prompt' WHEN 'text' THEN 'reading' WHEN 'audio' THEN 'listening' ELSE ${attempt}skill END skill`;

export async function enabled(db: D1Database) {
  return await db.prepare("SELECT " + on + " value").first<number>("value") === 1;
}

async function allowance(db: D1Database, start: number) {
  const costs = await db.prepare(`SELECT avg(CASE WHEN fresh=0 THEN ms END) review,count(CASE WHEN fresh=0 THEN 1 END) reviews,
      avg(CASE WHEN fresh=1 THEN ms END) fresh,count(CASE WHEN fresh=1 THEN 1 END) starts
    FROM (SELECT max(coalesce(event_json->>'$.before.state'=0,event_json->>'$.type'=0,0)) fresh,
        sum(min(CAST(coalesce(event_json->>'$.elapsedMs',event_json->>'$.time') AS INTEGER),60000)) ms
      FROM reviews WHERE reviewed_ms>=?1 AND reviewed_ms<?2 AND event_json->>'$.undone' IS NULL
      GROUP BY card_id,CAST((reviewed_ms-?1)/86400000 AS INTEGER)) WHERE ms>0`)
    .bind(start - 14 * day, start).first<{ review: number; reviews: number; fresh: number; starts: number }>();
  const review = costs && costs.reviews >= 50 ? costs.review : typical.review;
  const fresh = costs && costs.starts >= 20 ? costs.fresh : typical.fresh;
  const reviews = await db.prepare(`WITH today AS (SELECT card_id,max(event_json->>'$.before.state'=0) fresh FROM reviews
      WHERE reviewed_ms>=?1 AND event_json->>'$.undone' IS NULL GROUP BY +card_id)
    SELECT (SELECT count(*) FROM today WHERE coalesce(fresh,0)=0)
      +(SELECT count(*) FROM schedules WHERE ${active()} AND due_ms<?2 AND state_json->>'$.state'<>0 AND card_id NOT IN (SELECT card_id FROM today)) n`)
    .bind(start, start + day).first<number>("n") ?? 0;
  return Math.max(0, Math.min(most, Math.floor((budget - reviews * review) / fresh)));
}

async function savedLimit(db: D1Database, start: number) {
  return db.prepare("SELECT payload->>'$.limit' value FROM observations WHERE id='generatedLimit' AND at_ms>=?").bind(start).first<number>("value");
}

function saveLimit(db: D1Database, now: number, limit: number) {
  return db.prepare("INSERT OR REPLACE INTO observations(id,session,kind,at_ms,payload) VALUES('generatedLimit','generated','generatedLimit',?,?)")
    .bind(now, JSON.stringify({ limit })).run();
}

const idle = { slots: 0, wake: null, celebrate: false };

export function settle(db: D1Database, now: number) {
  return balance(db, now).catch(() => {
    console.error("Generated cards could not be updated");
    return idle;
  });
}

export async function balance(db: D1Database, now = Date.now()) {
  if (!await enabled(db)) return idle;
  await db.prepare(`UPDATE schedules SET suspended=1 WHERE card_id IN (
    SELECT c.id FROM cards c JOIN schedules s ON s.card_id=c.id
    WHERE s.card_id GLOB 'gen-*' AND s.suspended=0 AND s.revision=0 AND NOT (${wantedActive}))`).run();
  const start = dayStart(now);
  const row = await db.prepare(`SELECT
    (SELECT count(DISTINCT +card_id) FROM reviews WHERE reviewed_ms>=?1 AND event_json->>'$.undone' IS NULL AND event_json->>'$.before.state'=0) started,
    (SELECT count(*) FROM observations WHERE at_ms>=?1 AND (kind='cardDeleted' OR (kind IN ('generatedKnown','generatedReject') AND payload->>'$.suspended'=0))) passed,
    (SELECT count(*) FROM schedules WHERE suspended=0 AND due_ms<=?2 AND state_json->>'$.state'=0) waiting,
    (SELECT max(CASE kind WHEN 'generatedFinished' THEN 1 ELSE 2 END) FROM observations WHERE kind IN ('generatedFinished','generatedCelebrated')) finished`)
    .bind(start, now).first<{ started: number; passed: number; waiting: number; finished: number | null }>();
  if (!row) throw new Error("Missing totals");
  const taken = row.started + row.waiting;
  const saved = await savedLimit(db, start);
  const limit = saved ?? await allowance(db, start);
  const room = limit - taken;
  let added = 0;
  if (room > 0) {
    const { results } = await db.prepare(`SELECT c.id,c.target,coalesce(x.raw->>'$.targetReading','') reading FROM cards c
      JOIN schedules s ON s.card_id=c.id JOIN contexts x ON x.id=c.id
      WHERE ${usable} AND c.id IN (SELECT value FROM json_each(?1)) ORDER BY (SELECT key FROM json_each(?1) WHERE value=c.id)`).bind(JSON.stringify(await pick(db, now, room))).all<{ id: string; target: string; reading: string }>();
    added = results.length;
    if (results.length) {
      await db.batch(results.flatMap(({ id, target, reading }, i) => [
        db.prepare("UPDATE schedules SET suspended=0,due_ms=? WHERE card_id=? AND revision=0").bind(now - results.length + i, id),
        db.prepare(`INSERT INTO vocabulary(id,term,reading,source_status) SELECT ?,?,?,'UNKNOWN'
          WHERE NOT EXISTS (SELECT 1 FROM vocabulary WHERE term=?)`).bind("generated:" + target, target, reading, target),
      ]));
    }
  } else if (room < 0) {
    await db.prepare(`UPDATE schedules SET suspended=1 WHERE card_id IN (
      SELECT s.card_id FROM schedules s JOIN cards c ON c.id=s.card_id
      WHERE s.card_id GLOB 'gen-*' AND s.suspended=0 AND s.revision=0 ORDER BY s.due_ms DESC,c.rowid DESC LIMIT ?)`)
      .bind(-room).run();
  }
  const total = Math.min(limit, taken + added);
  if (saved === null && (total || !limit)) await saveLimit(db, now, total);
  const left = await db.prepare(`SELECT
    (SELECT count(*) FROM cards c JOIN schedules s ON s.card_id=c.id WHERE ${usable}) spare,
    (SELECT count(*) FROM schedules WHERE card_id GLOB 'gen-*' AND suspended=0 AND revision=0) unseen`)
    .first<{ spare: number; unseen: number }>();
  return {
    slots: row.passed,
    wake: left?.spare ? start + day : null,
    celebrate: row.finished === 1 && !left?.spare && !left?.unseen,
  };
}
