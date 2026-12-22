import { z } from "zod";
import { japaneseText } from "../src/contracts.ts";
import { empty, oversized } from "./reply.ts";
import { translate } from "./translate.ts";

const optional = (max:number) => z.string().max(max).trim();
const text = (max:number) => optional(max).min(1);
const japanese = (max:number) => text(max).regex(japaneseText);
const suggestions = z.object({
  alternatives:z.array(z.object({
    style:z.enum(["casual","polite","alternative"]).optional(),ja:japanese(1000),nuance:text(350),
  })).min(2).max(4).refine(phrases =>
    new Set(phrases.map(p => p.ja.normalize("NFKC").replace(/[\p{P}\s]/gu,""))).size === phrases.length),
  terms:z.array(z.object({
    word:japanese(80),reading:japanese(100),meaning:text(180),focus:z.boolean().catch(false),
  })).min(1).max(6),
});
const id = z.string().min(1).max(64);
const command = z.discriminatedUnion("action",[
  z.object({action:z.literal("list")}),
  z.object({action:z.literal("save"),entries:z.array(z.object({
    id:text(64),english:text(1500),context:optional(1000),notes:optional(2000),suggestions:suggestions.nullish(),
  })).min(1).max(50)}),
  z.object({action:z.literal("delete"),id}),
  z.object({action:z.literal("focus"),id,index:z.int().min(0).max(5),focus:z.boolean()}),
  z.object({action:z.literal("generate"),id}),
]);

function parse(body:string) {
  try { return command.parse(JSON.parse(body)); } catch { return; }
}

export async function expressions(db:D1Database, request:Request, model?:Parameters<typeof translate>[0]) {
  if (oversized(request,131072)) return empty(413);
  const body = await request.text();
  if (body.length > 131072) return empty(413);
  const data = parse(body);
  if (!data) return empty(400);
  switch (data.action) {
    case "list": {
      const {results} = await db.prepare(`SELECT id,english,context,notes,suggestions,created_ms AS created
        FROM expressions ORDER BY created_ms DESC,rowid DESC`).all<{suggestions:string|null}>();
      return Response.json(results.map(row => ({...row,suggestions:row.suggestions && JSON.parse(row.suggestions)})));
    }
    case "save": {
      const results = await db.batch(data.entries.map(entry => db.prepare(`INSERT INTO expressions(id,english,context,notes,suggestions,created_ms)
        VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`).bind(entry.id,entry.english,entry.context,entry.notes,
        entry.suggestions ? JSON.stringify(entry.suggestions) : null,Date.now())));
      return Response.json({added:results.reduce((n,row) => n+row.meta.changes,0)});
    }
    case "delete":
      await db.prepare("DELETE FROM expressions WHERE id=?").bind(data.id).run();
      return empty(204);
    case "focus": {
      const path = "$.terms["+data.index+"]";
      const result = await db.prepare(`UPDATE expressions SET suggestions=json_set(suggestions,?,json(?))
        WHERE id=? AND json_type(suggestions,?)='object'`).bind(path+".focus",String(data.focus),data.id,path).run();
      return empty(result.meta.changes ? 204 : 409);
    }
  }
  if (!model) return empty(503);
  const input = await db.prepare("SELECT english,context,notes FROM expressions WHERE id=? AND suggestions IS NULL")
    .bind(data.id).first<{english:string;context:string;notes:string}>();
  if (!input) return empty(409);
  let output;
  try { output = suggestions.parse(await translate(model,input)); } catch { return empty(502); }
  const saved = await db.prepare("UPDATE expressions SET suggestions=? WHERE id=? AND suggestions IS NULL")
    .bind(JSON.stringify(output),data.id).run();
  return saved.meta.changes ? Response.json(output) : empty(409);
}
