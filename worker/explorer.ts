import { forecasts } from "./study.ts";
const metrics = `WITH ranked AS (
  SELECT word_id,rating,at_ms,case when reveal_ms between 1 and 60000 then reveal_ms end ms,
    hint,replays,lookups,row_number() OVER (PARTITION BY word_id ORDER BY at_ms DESC,seq DESC) rn
  FROM word_attempts
)
SELECT word_id id,count(*) total,max(at_ms) last,
 sum(rating=1) lapses,sum(rn<=5) recent,sum(rn<=5 and rating=1) misses,
 sum(rn<=5 and rating=2) hard,
 sum(rn<=5 and (hint=1 or replays>0 or lookups>0)) assisted,
 round(avg(case when rn<=10 then ms end)) latency
FROM ranked GROUP BY word_id`;

export async function progress(db: D1Database) {
  const { results } = await db.prepare(metrics).all();
  return Response.json({ reviews: results });
}

export async function profile(db: D1Database, request: Request) {
  const { id } = await request.json<{ id: string }>();
  if (typeof id !== "string" || !id || id.length > 512) return new Response(null, { status: 400 });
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
    FROM related r JOIN live_contexts c ON c.id=r.context_id
    ORDER BY r.target DESC,r.mentioned DESC,length(c.sentence),c.id LIMIT 100`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT skill,at_ms atMs,rating,reveal_ms reveal,duration_ms duration,hint,replays,lookups
      FROM word_attempts WHERE word_id=? ORDER BY at_ms DESC,seq DESC LIMIT 100`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT skill,count(*) total,sum(rating>1) passed,round(avg(case when reveal_ms between 1 and 60000 then reveal_ms end)) latency,
      round(avg(case when duration_ms between 1 and 60000 then duration_ms end)) duration
      FROM word_attempts WHERE word_id=? GROUP BY skill`,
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
  if (Number(request.headers.get("Content-Length")) > 32768) return new Response(null, { status: 413 });
  const ids: unknown = await request.json().catch(() => null);
  if (!Array.isArray(ids) || ids.length > 50 || ids.some(id => typeof id !== "string" || id.length > 512))
    return new Response(null, { status: 400 });
  const { results } = await db.prepare(`SELECT ids.value id,substr(c.sentence,1,200) sentence,
      coalesce(c.raw->>'$.title',c.source) source
    FROM json_each(?) ids JOIN contexts c ON c.id=(
      SELECT x.id FROM word_contexts w JOIN live_contexts x ON x.id=w.context_id
      WHERE w.word_id=ids.value ORDER BY w.position<0 DESC,x.recorded_ms DESC LIMIT 1
    )`).bind(JSON.stringify(ids)).all();
  return Response.json(results);
}
