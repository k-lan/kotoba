import { japaneseText } from "../src/contracts.ts";
import { practiced, shown } from "./daily.ts";
import { forecasts } from "./study.ts";
import { empty, oversized } from "./reply.ts";
const metrics = `WITH targets AS MATERIALIZED (
  SELECT w.context_id,w.word_id,m.after_seq FROM word_contexts w LEFT JOIN word_marks m ON m.word_id=w.word_id
  WHERE w.position=-1
), ranked AS MATERIALIZED (
  SELECT t.word_id,a.seq,a.rating,a.at_ms,a.reveal_ms,a.hint,a.replays,a.lookups,
    row_number() OVER (PARTITION BY t.word_id ORDER BY a.at_ms DESC,a.seq DESC) rn
  FROM targets t CROSS JOIN attempts a ON a.context_id=t.context_id AND a.undone=0
  WHERE t.after_seq IS NULL OR a.seq>t.after_seq
), heard AS MATERIALIZED (
  SELECT k.* FROM ranked k JOIN reviews r ON r.seq=k.seq
  WHERE k.replays IS NOT NULL AND r.event_json->>'$.evidence.prompt'='audio' AND coalesce(r.event_json->>'$.evidence.heard',1)=1
), listening AS (
  SELECT h.word_id,count(DISTINCT CAST((h.at_ms+18000000)/86400000 AS INTEGER)) days FROM heard h
  LEFT JOIN (SELECT word_id,min(rn) rn FROM heard
    WHERE NOT coalesce(rating>=3 AND hint=0 AND replays=0 AND lookups=0,0) GROUP BY word_id) miss USING(word_id)
  WHERE miss.rn IS NULL OR h.rn<miss.rn GROUP BY h.word_id
)
SELECT word_id id,count(*) total,max(at_ms) last,
 sum(rating=1) lapses,sum(rn<=5) recent,sum(rn<=5 and rating=1) misses,
 sum(rn<=5 and rating=2) hard,
 sum(rn<=5 and (hint=1 or replays>0 or lookups>0)) assisted,
 coalesce(days,0) listeningDays,
 round(avg(case when rn<=10 and reveal_ms between 1 and 60000 then reveal_ms end)) latency
FROM ranked LEFT JOIN listening USING(word_id) GROUP BY word_id`;

type Reading = (term: string) => Promise<string>;

async function markWord(db: D1Database, term: unknown, reading: unknown, status: unknown, lookup?: Reading) {
  if (typeof term !== "string" || !term.trim() || term.length > 100 || term !== term.trim() ||
      !japaneseText.test(term) ||
      typeof reading !== "string" || reading.length > 100 ||
      (status !== "KNOWN" && status !== "DECK" && status !== "UNKNOWN" && status !== "IGNORED"))
    return empty(400);
  const { results } = await db.prepare("SELECT id,reading FROM vocabulary WHERE term=?").bind(term)
    .all<{ id: string; reading: string }>();
  const selected = results.length === 1 ? results[0] : results.find(row => row.reading === reading);
  if (results.length && !selected) return empty(409);
  const id = selected?.id ?? "marked:" + term;
  const pronunciation = selected?.reading ?? (reading || await lookup?.(term) || "");
  const ignore = status === "IGNORED";
  const statements = [
    db.prepare("INSERT OR IGNORE INTO vocabulary(id,term,reading,source_status) VALUES(?,?,?,'UNKNOWN')")
      .bind(id,term,pronunciation),
    db.prepare(`INSERT INTO vocabulary_choices(word_id,choice) VALUES(?,?)
      ON CONFLICT(word_id) DO UPDATE SET choice=excluded.choice`).bind(id,ignore ? "exclude" : "include"),
  ];
  if (!ignore) {
    statements.push(db.prepare(`INSERT OR REPLACE INTO word_marks(word_id,status,after_seq)
      VALUES(?,?,coalesce((SELECT max(seq) FROM reviews),0))`).bind(id,status));
  }
  await db.batch(statements);
  return Response.json({ id, word: term, reading: pronunciation, status, choice: ignore ? "exclude" : "include" });
}

export async function chooseWord(db: D1Database, request: Request, lookup?: Reading) {
  const { id, choice, word, reading, status } = await request.json<{
    id: string; choice: unknown; word: unknown; reading: unknown; status: unknown;
  }>();
  if (status !== undefined) return markWord(db, word, reading, status, lookup);
  if (typeof id !== "string" || !id || id.length > 512 ||
      (choice !== "exclude" && choice !== "include" && choice !== null))
    return empty(400);
  if (choice === null) {
    await db.prepare("DELETE FROM vocabulary_choices WHERE word_id=?").bind(id).run();
  } else {
    const saved = await db.prepare(`INSERT INTO vocabulary_choices(word_id,choice)
      SELECT id,? FROM vocabulary WHERE id=?
      ON CONFLICT(word_id) DO UPDATE SET choice=excluded.choice`).bind(choice,id).run();
    if (!saved.meta.changes) return empty(404);
  }
  return Response.json({ id, choice });
}

export async function progress(db: D1Database) {
  const { results } = await db.prepare(metrics).all();
  return Response.json({ reviews: results });
}

export async function learned(db: D1Database) {
  const { results } = await db.prepare(metrics)
    .all<{ id: string; recent: number; misses: number; hard: number; assisted: number; listeningDays: number }>();
  const steady = new Set<string>();
  const struggling = new Set<string>();
  for (const { id, recent, misses, hard, assisted, listeningDays } of results) {
    if (listeningDays >= 2 || (recent >= 5 && !misses && !hard && assisted < 2)) steady.add(id);
    else if (misses || hard) struggling.add(id);
  }
  return { steady, struggling };
}

export async function profile(db: D1Database, request: Request) {
  const { id } = await request.json<{ id: string }>();
  if (typeof id !== "string" || !id || id.length > 512) return empty(400);
  const [contexts, history, skills, actions] = await db.batch([
    db
      .prepare(
        `WITH related AS (
      SELECT context_id,max(position<0) target,max(position>=0) mentioned FROM word_contexts
      WHERE word_id=? GROUP BY context_id
    )
    SELECT c.id,c.sentence,c.audio,coalesce(c.raw->>'$.title',c.source) source,c.card_id card,r.target,r.mentioned,
      c.raw->>'$.startMs' start,c.raw->>'$.speaker' speaker,
      (SELECT count(*) FROM observations WHERE kind='exposure' AND json_extract(payload,'$.context')=coalesce(c.raw->>'$.id',c.id)) exposures
    FROM related r JOIN live_contexts c ON c.id=r.context_id WHERE ${shown("c.card_id")}
    ORDER BY r.target DESC,r.mentioned DESC,length(c.sentence),c.id LIMIT 100`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT ${practiced("r.", "a.")},at_ms atMs,a.rating,reveal_ms reveal,duration_ms duration,hint,replays,lookups
      FROM word_attempts a JOIN reviews r USING(seq) WHERE word_id=? ORDER BY at_ms DESC,seq DESC LIMIT 100`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT ${practiced("r.", "a.")},count(*) total,sum(a.rating>1) passed,round(avg(case when reveal_ms between 1 and 60000 then reveal_ms end)) latency,
      round(avg(case when duration_ms between 1 and 60000 then duration_ms end)) duration
      FROM word_attempts a JOIN reviews r USING(seq) WHERE word_id=? GROUP BY 1`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT kind,count(*) total FROM observations WHERE json_extract(payload,'$.wordId')=? OR
      (json_extract(payload,'$.lemma')=(SELECT term FROM vocabulary WHERE id=?) AND payload->>'$.reading'=(SELECT reading FROM vocabulary WHERE id=?)) GROUP BY kind`,
      )
      .bind(id, id, id),
  ]);
  return Response.json({
    forecast: await forecasts(db, id),
    contexts: contexts?.results,
    history: history?.results,
    skills: skills?.results,
    actions: actions?.results,
  });
}

export async function examples(db: D1Database, request: Request) {
  if (oversized(request, 32768)) return empty(413);
  const ids: unknown = await request.json().catch(() => null);
  if (!Array.isArray(ids) || ids.length > 50 || ids.some(id => typeof id !== "string" || id.length > 512))
    return empty(400);
  const { results } = await db.prepare(`SELECT ids.value id,substr(c.sentence,1,200) sentence,
      coalesce(c.raw->>'$.title',c.source) source
    FROM json_each(?) ids JOIN contexts c ON c.id=(
      SELECT x.id FROM word_contexts w JOIN live_contexts x ON x.id=w.context_id
      WHERE w.word_id=ids.value AND ${shown("x.card_id")} ORDER BY w.position<0 DESC,x.recorded_ms DESC LIMIT 1
    )`).bind(JSON.stringify(ids)).all();
  return Response.json(results);
}
