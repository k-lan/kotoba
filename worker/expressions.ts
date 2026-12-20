function valid(value: unknown, max: number) {
  return typeof value === "string" && value.length <= max;
}

export async function expressions(db: D1Database, request: Request) {
  if (Number(request.headers.get("Content-Length")) > 32768) return new Response(null, { status: 413 });
  const body = await request.json<{ action?: unknown; entries?: unknown }>().catch(() => null);
  if (body?.action === "list") {
    const { results } = await db
      .prepare(
        `SELECT id,english,context,notes,suggestions,created_ms AS created
      FROM expressions ORDER BY created_ms DESC,rowid DESC`,
      )
      .all<{ suggestions: string | null }>();
    return Response.json(
      results.map((row) => ({ ...row, suggestions: row.suggestions && JSON.parse(row.suggestions) })),
    );
  }
  if (body?.action !== "save" || !Array.isArray(body.entries) || body.entries.length !== 1)
    return new Response(null, { status: 400 });
  const { id, english, context, notes, suggestions } = body.entries[0] ?? {};
  if (
    !valid(id, 64) ||
    !id.trim() ||
    !valid(english, 1500) ||
    !english.trim() ||
    !valid(context, 1000) ||
    !valid(notes, 2000) ||
    suggestions != null
  )
    return new Response(null, { status: 400 });
  const result = await db
    .prepare(
      `INSERT INTO expressions(id,english,context,notes,created_ms)
    VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING`,
    )
    .bind(id.trim(), english.trim(), context.trim(), notes.trim(), Date.now())
    .run();
  return Response.json({ added: result.meta.changes });
}
