import type { DeletedAction, DeletedCard } from "../src/contracts.ts";
import { empty, oversized } from "./reply.ts";

async function list(db: D1Database) {
  const { results } = await db.prepare(`SELECT o.id eventId,o.at_ms at,c.sentence ja,c.target,c.definition
    FROM observations o JOIN cards c ON c.id=o.payload->>'$.card'
    WHERE o.kind='cardDeleted' ORDER BY o.rowid DESC`).all<DeletedCard>();
  return Response.json(results);
}

type Mark = { id: string; status: string | null; after: number | null };

export async function remove(db: D1Database, id: string, unknown: boolean, eventId: string = crypto.randomUUID()) {
  const word = await db.prepare(`SELECT coalesce((SELECT o.lemma FROM live_contexts l
    JOIN occurrences o ON o.context_id=l.id AND o.position=-1 WHERE l.card_id=c.id),c.target) word
    FROM cards c WHERE c.id=?`).bind(id).first<string>("word");
  if (word === null) return empty(409);
  const mark: Mark | undefined = unknown && word ? await db.prepare(`SELECT v.id,m.status,m.after_seq after FROM vocabulary v
    LEFT JOIN word_marks m ON m.word_id=v.id WHERE v.term=?1 ORDER BY v.id IN (SELECT w.word_id FROM word_contexts w
      JOIN live_contexts l ON l.id=w.context_id WHERE w.position=-1 AND l.card_id=?2) DESC,v.rowid LIMIT 1`)
    .bind(word, id).first<Mark>() ?? { id: "marked:" + word, status: null, after: null } : undefined;
  const saved = "EXISTS (SELECT 1 FROM observations WHERE id=?)";
  const [event] = await db.batch([
    db.prepare(`INSERT INTO observations(id,session,kind,at_ms,payload) SELECT ?,'review','cardDeleted',?,?
      WHERE EXISTS (SELECT 1 FROM schedules WHERE card_id=? AND suspended=0)`)
      .bind(eventId, Date.now(), JSON.stringify({ card: id, word, mark }), id),
    db.prepare("UPDATE schedules SET suspended=1,revision=revision+1 WHERE card_id=? AND suspended=0").bind(id),
    ...(mark ? [
      db.prepare("INSERT OR IGNORE INTO vocabulary(id,term,reading,source_status) SELECT ?,?,'','UNKNOWN' WHERE " + saved)
        .bind(mark.id, word, eventId),
      db.prepare(`INSERT OR REPLACE INTO word_marks(word_id,status,after_seq)
        SELECT ?,'UNKNOWN',coalesce((SELECT max(seq) FROM reviews),0) WHERE ` + saved).bind(mark.id, eventId),
    ] : []),
  ]);
  return event?.meta.changes ? Response.json({ eventId }) : empty(409);
}

export async function restore(db: D1Database, eventId: string) {
  const payload = await db.prepare("SELECT payload FROM observations WHERE id=? AND kind='cardDeleted'").bind(eventId).first<string>("payload");
  if (!payload) return empty(409);
  const { card, mark }: { card: string; mark?: Mark } = JSON.parse(payload);
  await db.batch([
    db.prepare("UPDATE schedules SET suspended=0,revision=revision-1 WHERE suspended=1 AND card_id=?").bind(card),
    ...(mark ? [mark.status
      ? db.prepare("UPDATE word_marks SET status=?,after_seq=? WHERE word_id=? AND status='UNKNOWN'").bind(mark.status, mark.after, mark.id)
      : db.prepare("DELETE FROM word_marks WHERE word_id=? AND status='UNKNOWN'").bind(mark.id)] : []),
    db.prepare("DELETE FROM observations WHERE id=?").bind(eventId),
  ]);
  return empty(204);
}

export async function deleted(db: D1Database, request: Request) {
  if (oversized(request, 1024)) return empty(413);
  const body = await request.json<DeletedAction>().catch(() => null);
  if (body?.action === "list") return list(db);
  if (body?.action === "delete" && typeof body.id === "string") return remove(db, body.id, body.unknown === true);
  if (body?.action === "restore" && typeof body.eventId === "string") return restore(db, body.eventId);
  return empty(400);
}
