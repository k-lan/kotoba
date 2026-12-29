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
const cardWord = z.object({
  reading: z.string().max(100), forms: z.array(spelling).min(1).max(30), stems: z.array(spelling).max(30), exclude: z.string().nullish(),
});

export async function wordCards(db: D1Database, request: Request) {
  if (oversized(request, 32768)) return empty(413);
  const parsed = cardWord.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return empty(400);
  const { reading, forms, stems, exclude } = parsed.data;
  const { results } = await db.prepare(`WITH uses AS MATERIALIZED (
      SELECT context_id,max(reading IN ('',?1)) same,max(position<0 AND reading IN ('',?1)) target
      FROM occurrences WHERE lemma IN (SELECT value FROM json_each(?2)) GROUP BY context_id
    ), found AS (
      SELECT c.*,CASE WHEN u.target THEN 'target' WHEN u.same THEN 'sentence'
        WHEN u.same IS NULL AND EXISTS (SELECT 1 FROM json_each(?3) s WHERE instr(c.sentence,s.value)>0) THEN 'possible' END fit
      FROM cards c JOIN live_contexts l ON l.card_id=c.id LEFT JOIN uses u ON u.context_id=l.id
      WHERE c.id<>?4 AND ${shown("c.id")}
        AND NOT EXISTS (SELECT 1 FROM observations WHERE kind='cardDeleted' AND payload->>'$.card'=c.id)
    )
    SELECT f.id,f.sentence ja,f.target,f.definition,f.audio_key audio,f.image_key image,f.created_ms created,
      coalesce(x.source,'card') source,x.raw->>'$.startMs' startMs,f.fit
    FROM found f LEFT JOIN contexts x ON x.id=f.id WHERE f.fit IS NOT NULL
    ORDER BY f.fit='target' DESC,f.fit='sentence' DESC,f.created_ms DESC,f.id LIMIT 200`)
    .bind(reading, JSON.stringify(forms), JSON.stringify(stems), exclude ?? "").all<WordCard>();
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
