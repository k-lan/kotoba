import type { DeletedAction, DeletedCard } from "../src/contracts.ts";
import { empty, oversized } from "./reply.ts";

async function list(db: D1Database) {
  const { results } = await db.prepare(`SELECT o.id eventId,o.at_ms at,c.sentence ja,c.target,c.definition
    FROM observations o JOIN cards c ON c.id=o.payload->>'$.card'
    WHERE o.kind='cardDeleted' ORDER BY o.rowid DESC`).all<DeletedCard>();
  return Response.json(results);
}

export async function remove(db: D1Database, id: string, eventId: string = crypto.randomUUID()) {
  const [saved] = await db.batch([
    db.prepare(`INSERT INTO observations(id,session,kind,at_ms,payload)
      SELECT ?,'review','cardDeleted',?,json_object('card',c.id,'word',coalesce((SELECT o.lemma FROM live_contexts l
        JOIN occurrences o ON o.context_id=l.id AND o.position=-1 WHERE l.card_id=c.id),c.target))
      FROM cards c WHERE c.id=? AND EXISTS (SELECT 1 FROM schedules WHERE card_id=c.id AND suspended=0)`)
      .bind(eventId, Date.now(), id),
    db.prepare("UPDATE schedules SET suspended=1,revision=revision+1 WHERE card_id=? AND suspended=0").bind(id),
  ]);
  return saved?.meta.changes ? Response.json({ eventId }) : empty(409);
}

export async function restore(db: D1Database, eventId: string) {
  const [, removed] = await db.batch([
    db.prepare(`UPDATE schedules SET suspended=0,revision=revision-1 WHERE suspended=1
      AND card_id=(SELECT payload->>'$.card' FROM observations WHERE id=? AND kind='cardDeleted')`).bind(eventId),
    db.prepare("DELETE FROM observations WHERE id=? AND kind='cardDeleted'").bind(eventId),
  ]);
  return empty(removed?.meta.changes ? 204 : 409);
}

export async function deleted(db: D1Database, request: Request) {
  if (oversized(request, 1024)) return empty(413);
  const body = await request.json<DeletedAction>().catch(() => null);
  if (body?.action === "list") return list(db);
  if (body?.action === "delete" && typeof body.id === "string") return remove(db, body.id);
  if (body?.action === "restore" && typeof body.eventId === "string") return restore(db, body.eventId);
  return empty(400);
}
