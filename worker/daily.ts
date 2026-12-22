export const ready = 30;
const daily = 15;
const backlog = 150;
export const day = 86400000;

const on = "coalesce((SELECT payload->>'$.on' FROM observations WHERE kind='generatedCards' ORDER BY rowid DESC LIMIT 1),0)";

export function active(schedule = "schedules") {
  return `${schedule}.suspended=0 AND (${schedule}.card_id NOT GLOB 'gen-*' OR ${on}=1)`;
}

export function shown(column: string) {
  return `(${column} IS NULL OR ${column} NOT GLOB 'gen-*' OR EXISTS (SELECT 1 FROM schedules g WHERE g.card_id=${column} AND ${active("g")}))`;
}

const wanted = `NOT EXISTS (SELECT 1 FROM vocabulary v LEFT JOIN word_marks m ON m.word_id=v.id LEFT JOIN vocabulary_choices x ON x.word_id=v.id
    WHERE v.term=c.target AND (upper(coalesce(m.status,v.source_status)) IN ('KNOWN','IGNORED') OR x.choice='exclude'))
  AND NOT EXISTS (SELECT 1 FROM cards o JOIN schedules q ON q.card_id=o.id WHERE o.target=c.target AND o.id<>c.id AND q.suspended=0)
  AND NOT EXISTS (SELECT 1 FROM observations d WHERE d.kind='cardDeleted' AND d.payload->>'$.word'=c.target)`;
export const usable = "s.card_id GLOB 'gen-*' AND s.suspended=1 AND s.revision=0 AND " + wanted;

export const practiced = (event: string, attempt: string) =>
  `CASE ${event}event_json->>'$.evidence.prompt' WHEN 'text' THEN 'reading' WHEN 'audio' THEN 'listening' ELSE ${attempt}skill END skill`;

export function dayStart(now: number) {
  return Math.floor((now + 18000000) / day) * day - 18000000;
}

export async function enabled(db: D1Database) {
  return await db.prepare("SELECT " + on + " value").first<number>("value") === 1;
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
    WHERE s.card_id GLOB 'gen-*' AND s.suspended=0 AND s.revision=0 AND NOT (${wanted}))`).run();
  const start = dayStart(now);
  const row = await db.prepare(`SELECT
    (SELECT count(DISTINCT card_id) FROM reviews WHERE reviewed_ms>=?1 AND event_json->>'$.undone' IS NULL AND event_json->>'$.before.state'=0) started,
    (SELECT count(*) FROM observations WHERE at_ms>=?1 AND (kind='cardDeleted' OR (kind IN ('generatedKnown','generatedReject') AND payload->>'$.suspended'=0))) passed,
    (SELECT count(*) FROM schedules WHERE suspended=0 AND due_ms<=?2 AND state_json->>'$.state'=0) waiting,
    (SELECT count(*) FROM schedules WHERE suspended=0 AND due_ms<=?2 AND state_json->>'$.state'<>0) due,
    (SELECT max(CASE kind WHEN 'generatedFinished' THEN 1 ELSE 2 END) FROM observations WHERE kind IN ('generatedFinished','generatedCelebrated')) finished`)
    .bind(start, now).first<{ started: number; passed: number; waiting: number; due: number; finished: number | null }>();
  if (!row) throw new Error("Missing totals");
  const room = row.due > backlog ? -row.waiting : daily - row.started - row.waiting;
  if (room > 0) {
    const { results } = await db.prepare(`SELECT c.id,c.target,coalesce(x.raw->>'$.targetReading','') reading FROM cards c
      JOIN schedules s ON s.card_id=c.id JOIN contexts x ON x.id=c.id
      WHERE ${usable} ORDER BY c.created_ms,c.rowid LIMIT ?`).bind(room).all<{ id: string; target: string; reading: string }>();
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
  const left = await db.prepare(`SELECT
    (SELECT count(*) FROM cards c JOIN schedules s ON s.card_id=c.id WHERE ${usable}) spare,
    (SELECT count(*) FROM schedules WHERE card_id GLOB 'gen-*' AND suspended=0 AND revision=0) unseen`)
    .first<{ spare: number; unseen: number }>();
  return {
    slots: row.passed,
    wake: left?.spare && row.due <= backlog ? start + day : null,
    celebrate: row.finished === 1 && !left?.spare && !left?.unseen,
  };
}
