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
  const [reviews, probes, habits] = await db.batch([
    db.prepare(metrics),
    db.prepare(`SELECT payload->>'$.wordId' id,count(*) trials,sum(payload->>'$.passed'=1) hits,max(at_ms) practiced
      FROM observations WHERE kind='probe' AND json_type(payload,'$.passed') IN ('true','false') GROUP BY 1`),
    db
      .prepare(
        `SELECT skill,case when hint=1 then 'hint' when replays>0 then 'replay' else 'alone' end mode,
      count(*) total,sum(rating>1) passed,round(avg(reveal_ms)) latency
      FROM attempts WHERE undone=0 AND reveal_ms BETWEEN 1 AND 60000 AND at_ms>=?
      GROUP BY 1,2`,
      )
      .bind(Date.now() - 30 * 86400000),
  ]);
  return Response.json({ reviews: reviews?.results, probes: probes?.results, habits: habits?.results });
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
      (SELECT count(*) FROM observations WHERE kind='exposure' AND json_extract(payload,'$.context')=coalesce(c.raw->>'$.id',c.id)) exposures,
      (SELECT max(at_ms) FROM observations WHERE kind='probe' AND json_extract(payload,'$.context')=c.id AND payload->>'$.wordId'=?) practiced
    FROM related r JOIN live_contexts c ON c.id=r.context_id
    ORDER BY r.target DESC,r.mentioned DESC,practiced ASC,length(c.sentence),c.id LIMIT 100`,
      )
      .bind(id, id),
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

export async function sources(db: D1Database, request: Request) {
  const { source } = await request.json<{ source?: string }>();
  if (source === undefined)
    return Response.json(
      (
        await db
          .prepare(
            `SELECT source,max(raw->>'$.title') title,count(*) total FROM contexts WHERE card_id IS NULL GROUP BY source ORDER BY max(recorded_ms) DESC LIMIT 200`,
          )
          .all()
      ).results,
    );
  if (typeof source !== "string" || !source || source.length > 512)
    return new Response(null, { status: 400 });
  const { results } = await db
    .prepare(
      `SELECT c.raw->>'$.id' id,c.sentence,c.raw->>'$.startMs' startMs,c.raw->>'$.endMs' endMs,
   c.raw->>'$.speaker' speaker,c.raw->'$.tokens' tokens,c.raw->'$.patterns' patterns,
   (SELECT count(*) FROM observations WHERE kind='exposure' AND json_extract(payload,'$.context')=c.raw->>'$.id') seen
   FROM contexts c WHERE source=? AND card_id IS NULL ORDER BY startMs,c.id LIMIT 3000`,
    )
    .bind(source)
    .all();
  return Response.json(results);
}

export async function practice(db: D1Database, request: Request) {
  const { ids } = await request.json<{ ids: string[] }>();
  if (
    !Array.isArray(ids) ||
    ids.length > 12000 ||
    ids.some((id) => typeof id !== "string" || id.length > 512)
  )
    return new Response(null, { status: 400 });
  const { results } = await db
    .prepare(
      `WITH candidates AS (
    SELECT j.key priority,w.word_id wordId,c.id,c.audio,c.sentence,
      (SELECT max(at_ms) FROM observations WHERE kind='probe' AND json_extract(payload,'$.context')=c.id AND payload->>'$.wordId'=w.word_id) last
    FROM json_each(?) j JOIN word_contexts w ON w.word_id=j.value
    JOIN live_contexts c ON c.id=w.context_id
    WHERE w.position>=0 AND c.card_id IS NOT NULL AND length(c.audio)>0 AND length(c.sentence) BETWEEN 3 AND 90
      AND NOT EXISTS (SELECT 1 FROM word_contexts t JOIN contexts x ON x.id=t.context_id
        WHERE t.word_id=w.word_id AND t.position<0 AND (x.audio=c.audio OR x.sentence=c.sentence OR x.card_id=c.card_id))
    GROUP BY j.key,c.id
  ), ranked AS (
    SELECT *,row_number() OVER (PARTITION BY wordId ORDER BY last IS NOT NULL,last,length(sentence),id) rn FROM candidates
  ) SELECT wordId,id,sentence,audio FROM ranked WHERE rn=1 GROUP BY audio ORDER BY min(priority) LIMIT 12`,
    )
    .bind(JSON.stringify(ids))
    .all();
  return Response.json(results);
}

export async function forms(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT o.surface,o.lemma,o.reading FROM occurrences o JOIN vocabulary v
  ON v.term=o.lemma AND v.reading=o.reading WHERE o.position>=0 AND o.lemma<>o.surface
  GROUP BY o.surface HAVING count(distinct v.id)=1`,
    )
    .all<{ surface: string; lemma: string; reading: string }>();
  return Response.json(results.map((r) => [r.surface, r.lemma, r.reading]));
}
