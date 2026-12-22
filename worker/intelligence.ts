import { shown } from "./daily.ts";

function key(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= 512;
}

function token(value: unknown) {
  return (
    typeof value === "string" ||
    (Array.isArray(value) && key(value[0]) && value.every((part) => typeof part === "string"))
  );
}

function invalid() {
  return new Response(null, { status: 400 });
}

export async function ingest(db: D1Database, request: Request) {
  if (Number(request.headers.get("content-length")) > 65536) return new Response(null, { status: 413 });
  const body = await request.text();
  if (new TextEncoder().encode(body).length > 65536) return new Response(null, { status: 413 });
  const rows: unknown = JSON.parse(body);
  if (!Array.isArray(rows) || !rows.length || rows.length > 50) return invalid();
  const statements: D1PreparedStatement[] = [];
  for (const row of rows) {
    if (!row || !key(row.id) || !key(row.kind)) return invalid();
    const raw = JSON.stringify(row);
    if (row.kind === "context") {
      if (
        !key(row.source) ||
        typeof row.sentence !== "string" ||
        !row.sentence.trim() ||
        !Array.isArray(row.tokens) ||
        row.tokens.length > 512 ||
        !row.tokens.every(token) ||
        ![row.audio, row.image, row.target, row.targetReading, row.targetAccent].every(
          (v) => v === undefined || typeof v === "string",
        )
      )
        return invalid();
      statements.push(
        db
          .prepare(
            `INSERT INTO contexts(id,source,sentence,target,audio,image,raw)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`,
          )
          .bind(
            "source:" + row.id,
            row.source,
            row.sentence,
            row.target ?? null,
            row.audio ?? null,
            row.image ?? null,
            raw,
          ),
      );
    } else {
      if (!key(row.session) || !Number.isSafeInteger(row.at) || row.at < 0) return invalid();
      statements.push(
        db
          .prepare(
            "INSERT INTO observations(id,session,kind,at_ms,payload) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
          )
          .bind(row.id, row.session, row.kind, row.at, raw),
      );
    }
  }
  const result = await db.batch(statements);
  return Response.json({ inserted: result.reduce((sum, r) => sum + r.meta.changes, 0) });
}

export async function insight(db: D1Database, request: Request) {
  const { term, reading, exclude } = await request.json<{
    term: string;
    reading: string;
    exclude?: string;
  }>();
  if (!key(term) || typeof reading !== "string" || reading.length > 512) return invalid();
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
        `SELECT CASE event_json->>'$.evidence.prompt' WHEN 'text' THEN 'reading' WHEN 'audio' THEN 'listening'
          ELSE skill END skill,count(*) total,sum(rating>1) passed FROM word_reviews WHERE word_id=? GROUP BY 1`,
      )
      .bind(id),
  ]);
  return Response.json({ examples: examples?.results, history: history?.results });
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
