import { z } from "zod";
import type { WordCard } from "../src/contracts.ts";
import { practiced, shown } from "./daily.ts";
import { empty, oversized } from "./reply.ts";

const key = z.string().max(512).regex(/\S/);
const text = z.string().optional();
const token = z.union([z.string(), z.tuple([key], z.string())]);
const row = z.union([
  z.object({
    id: key, kind: z.literal("context"), source: key, sentence: z.string().regex(/\S/), tokens: z.array(token).max(512),
    audio: text, image: text, target: text, targetReading: text, targetAccent: text,
  }),
  z.object({ id: key, kind: key.refine((kind) => kind !== "context"), session: key, at: z.int().min(0) }),
]);
const batch = z.array(row).min(1).max(50);
const word = z.object({ term: key, reading: z.string().max(512), exclude: z.string().nullish() });

export async function ingest(db: D1Database, request: Request) {
  if (oversized(request, 65536)) return empty(413);
  const body = await request.text();
  if (new TextEncoder().encode(body).length > 65536) return empty(413);
  const rows: unknown[] = JSON.parse(body);
  const parsed = batch.safeParse(rows);
  if (!parsed.success) return empty(400);
  const result = await db.batch(parsed.data.map((row, i) => {
    const raw = JSON.stringify(rows[i]);
    return "tokens" in row
      ? db.prepare("INSERT INTO contexts(id,source,sentence,target,audio,image,raw) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING")
        .bind("source:" + row.id, row.source, row.sentence, row.target ?? null, row.audio ?? null, row.image ?? null, raw)
      : db.prepare("INSERT INTO observations(id,session,kind,at_ms,payload) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING")
        .bind(row.id, row.session, row.kind, row.at, raw);
  }));
  return Response.json({ inserted: result.reduce((sum, r) => sum + r.meta.changes, 0) });
}

export async function insight(db: D1Database, request: Request) {
  const parsed = word.safeParse(await request.json());
  if (!parsed.success) return empty(400);
  const { term, reading, exclude } = parsed.data;
  const matches = await db
    .prepare("SELECT id FROM vocabulary WHERE term=? AND (?='' OR reading=?) LIMIT 2")
    .bind(term, reading, reading)
    .all<{ id: string }>();
  const id = matches.results[0]?.id;
  if (!id || matches.results.length !== 1) return Response.json({ examples: [], history: [] });
  const [examples, history] = await db.batch([
    db
      .prepare(
        `SELECT DISTINCT c.sentence FROM word_contexts w JOIN contexts c ON c.id=w.context_id
      WHERE w.word_id=? AND (c.card_id IS NULL OR (c.card_id<>? AND c.id=(
        SELECT id FROM contexts x WHERE x.card_id=c.card_id ORDER BY first_seq DESC,rowid DESC LIMIT 1) AND ${shown("c.card_id")}))
      ORDER BY c.sentence LIMIT 5`,
      )
      .bind(id, exclude ?? ""),
    db
      .prepare(
        `SELECT ${practiced("", "")},count(*) total,sum(rating>1) passed FROM word_reviews WHERE word_id=? GROUP BY 1`,
      )
      .bind(id),
  ]);
  return Response.json({ examples: examples?.results, history: history?.results });
}

const spelling = z.string().min(1).max(100);
const cardWords = z.object({
  words: z.array(z.object({ forms: z.array(spelling).min(1).max(30), reading: z.string().max(100) })).min(1).max(40),
  exclude: z.string().nullish(),
});

export async function wordCards(db: D1Database, request: Request) {
  if (oversized(request, 65536)) return empty(413);
  const parsed = cardWords.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return empty(400);
  const { words, exclude } = parsed.data;
  const { results } = await db.prepare(`SELECT w.key word,c.id,c.sentence ja,c.target,c.definition,c.audio_key audio,c.image_key image,
      c.created_ms created,coalesce(x.source,'card') source,x.raw->>'$.startMs' startMs
    FROM json_each(?1) w CROSS JOIN json_each(w.value,'$.forms') f
      CROSS JOIN occurrences o ON o.lemma=f.value AND o.reading IN ('',w.value->>'$.reading') AND o.position<0
      CROSS JOIN live_contexts l ON l.id=o.context_id
      CROSS JOIN cards c ON c.id=l.card_id
      LEFT JOIN contexts x ON x.id=c.id
    WHERE c.id<>?2 AND ${shown("c.id")}
      AND NOT EXISTS (SELECT 1 FROM observations WHERE kind='cardDeleted' AND payload->>'$.card'=c.id)
    GROUP BY w.key,c.id ORDER BY c.created_ms DESC,c.id LIMIT 500`)
    .bind(JSON.stringify(words), exclude ?? "").all<WordCard>();
  return Response.json(results);
}

export async function dictionaryHistory(db: D1Database) {
  const [queries, words] = await db.batch([
    db.prepare(`SELECT payload->>'$.query' query,count(*) total,max(at_ms) last
      FROM observations WHERE kind='dictionarySearch' AND json_type(payload,'$.query')='text'
      GROUP BY query ORDER BY last DESC`),
    db.prepare(`WITH activity AS (
        SELECT kind,at_ms,json_extract(payload,'$.lemma') lemma,coalesce(payload->>'$.reading','') reading,
          payload->>'$.durationMs' duration
        FROM observations WHERE kind IN ('dictionaryOpen','dictionaryTime','dictionaryView','lookup','dictionary')
          AND json_type(payload,'$.lemma')='text'
      )
      SELECT lemma,reading,sum(kind='dictionaryOpen') opens,sum(kind='dictionaryView') views,
        sum(kind='lookup') lookups,sum(kind='dictionary') external,
        sum(CASE WHEN kind='dictionaryTime' THEN duration ELSE 0 END) duration,
        max(CASE WHEN kind IN ('lookup','dictionaryOpen','dictionary') THEN at_ms END) last
      FROM activity WHERE length(lemma)>0 GROUP BY lemma,reading HAVING last IS NOT NULL ORDER BY last DESC`),
  ]);
  return Response.json({ queries: queries?.results, words: words?.results });
}
