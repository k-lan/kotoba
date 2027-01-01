import { z } from "zod";
import type { PhoneCard, PhoneEvent, PhoneRemoval, PhoneReply, PhoneSync } from "../src/contracts.ts";
import { day, readState, type Scheduler } from "../src/features/study/shared.ts";
import { active, settle } from "./daily.ts";
import * as deleted from "./deleted.ts";
import * as generated from "./generated.ts";
import { empty } from "./reply.ts";
import { model, notes, record, revert, rowFields, summaryQuery, type Row } from "./study.ts";

const ahead = 7 * day;
const eventId = z.uuid();
const id = z.string().min(1).max(512);
const removal = z.enum(["known", "reject", "delete", "forget"]);
const evidence = z.record(z.string(), z.unknown()).refine(value => JSON.stringify(value).length <= 8192);
const schema: z.ZodType<PhoneSync> = z.object({
  library: z.boolean(),
  events: z.array(z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("grade"), eventId, id, at: z.int().min(0), rating: z.union([z.literal(1), z.literal(3)]),
      elapsedMs: z.int().min(0).max(60000), evidence,
    }),
    z.object({ kind: z.literal("undo"), eventId }),
    z.object({ kind: z.literal("remove"), eventId, id, removal }),
    z.object({ kind: z.literal("restore"), eventId, removal }),
  ])).max(20),
});

const deletes = (kind: PhoneRemoval) => kind === "delete" || kind === "forget";

async function grade(db: D1Database, scheduler: Scheduler, event: Extract<PhoneEvent, { kind: "grade" }>, now: number) {
  if (await db.prepare("SELECT 1 FROM reviews WHERE event_id=?").bind(event.eventId).first()) return true;
  const at = Math.min(event.at, now);
  for (let i = 0; i < 3; i++) {
    const row = await db.prepare("SELECT " + rowFields + ",suspended FROM schedules WHERE card_id=? AND (suspended=0 OR (card_id GLOB 'gen-*' AND revision=0))")
      .bind(event.id).first<Row & { suspended: number }>();
    if (!row || at < Number(readState(row).last_review ?? 0)) return false;
    if (row.suspended) await db.prepare("UPDATE schedules SET suspended=0 WHERE card_id=? AND revision=0").bind(event.id).run();
    if (await record(db, scheduler, row, { ...event, at })) return true;
  }
  throw new Error("D1_ERROR: A card kept changing");
}

async function undo(db: D1Database, event: string) {
  const undone = await db.prepare("SELECT event_json->>'$.undone' IS NOT NULL undone FROM reviews WHERE event_id=?").bind(event).first<number>("undone");
  return undone !== 0 || revert(db, event);
}

async function remove(db: D1Database, { eventId, id, removal }: Extract<PhoneEvent, { kind: "remove" }>) {
  if (await db.prepare("SELECT 1 FROM observations WHERE id=?").bind(eventId).first()) return true;
  return (deletes(removal) ? await deleted.remove(db, id, removal === "forget", eventId) : await generated.remove(db, id, removal === "known", eventId)).ok;
}

async function library(db: D1Database, weights: string) {
  const now = Date.now();
  const { slots, wake } = await settle(db, now);
  const { results } = await db.prepare("SELECT " + rowFields + " FROM schedules WHERE " + active() + " AND due_ms<=? ORDER BY due_ms,card_id")
    .bind(now + ahead).all<Row>();
  const [saved, reviewed] = await Promise.all([
    notes(db, results.map(row => row.id)),
    summaryQuery(db, now).first<number>("reviewed"),
  ]);
  const cards = results.flatMap(({ id, due, state }): PhoneCard[] => {
    const note = saved.get(id);
    if (!note) return [];
    const { ja, target, definition, audio, image, analysis, written, first } = note;
    return [{ id, due, state, ja, target, definition, audio, image, analysis, written, first }];
  });
  return { at: now, weights, reviewed: reviewed ?? 0, slots, wake, cards };
}

export async function syncPhone(db: D1Database, request: Request) {
  const body = await request.text();
  if (body.length > 262144) return empty(413);
  const parsed = schema.safeParse(JSON.parse(body));
  if (!parsed.success) return empty(400);
  const { weights, scheduler } = await model(db);
  let skipped = 0;
  for (const event of parsed.data.events) {
    if (event.kind === "restore") {
      await (deletes(event.removal) ? deleted : generated).restore(db, event.eventId);
      continue;
    }
    const saved = event.kind === "grade" ? await grade(db, scheduler, event, Date.now())
      : event.kind === "undo" ? await undo(db, event.eventId)
      : await remove(db, event);
    if (!saved) skipped++;
  }
  return Response.json({ skipped, ...(parsed.data.library && { library: await library(db, weights) }) } satisfies PhoneReply);
}
