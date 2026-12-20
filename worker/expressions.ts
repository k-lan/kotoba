import { translate } from "./translate.ts";

function record(value: unknown): value is Record<string,unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(value: unknown, max: number, optional = false) {
  if (typeof value !== "string" || value.length > max || (!optional && !value.trim())) throw new Error();
  return value.trim();
}

function japanese(value: unknown, max: number) {
  const text = field(value,max);
  if (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) throw new Error();
  return text;
}

function suggestions(value: unknown) {
  if (!record(value)) throw new Error();
  const {alternatives,terms} = value;
  if (!Array.isArray(alternatives) || alternatives.length < 2 || alternatives.length > 4 ||
      !Array.isArray(terms) || !terms.length || terms.length > 6) throw new Error();
  const phrases = alternatives.map((item:unknown) => {
    if (!record(item)) throw new Error();
    const style = item["style"];
    if (style !== undefined && style !== "casual" && style !== "polite" && style !== "alternative") throw new Error();
    return {style,ja:japanese(item["ja"],1000),nuance:field(item["nuance"],350)};
  });
  if (new Set(phrases.map(p => p.ja.normalize("NFKC").replace(/[\p{P}\s]/gu,""))).size !== phrases.length) throw new Error();
  const vocabulary = terms.map((item:unknown) => {
    if (!record(item)) throw new Error();
    return {
      word:japanese(item["word"],80),reading:japanese(item["reading"],100),
      meaning:field(item["meaning"],180),focus:item["focus"] === true,
    };
  });
  return {alternatives:phrases,terms:vocabulary};
}

function insert(db:D1Database, data:unknown) {
  if (!record(data)) throw new Error();
  const {id,english,context,notes,suggestions:result} = data;
  return db.prepare(`INSERT INTO expressions(id,english,context,notes,suggestions,created_ms)
    VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`).bind(
    field(id,64),field(english,1500),field(context,1000,true),field(notes,2000,true),
    result == null ? null : JSON.stringify(suggestions(result)),Date.now(),
  );
}

export async function expressions(db:D1Database, request:Request, model?:Parameters<typeof translate>[0]) {
  const bad = () => new Response(null,{status:400});
  const stale = () => new Response(null,{status:409});
  if (Number(request.headers.get("Content-Length")) > 131072) return new Response(null,{status:413});
  const body = await request.text();
  if (body.length > 131072) return new Response(null,{status:413});
  let data:unknown;
  try { data = JSON.parse(body); } catch { return bad(); }
  if (!record(data)) return bad();
  const {action,id,index,focus,entries} = data;
  if (action === "list") {
    const {results} = await db.prepare(`SELECT id,english,context,notes,suggestions,created_ms AS created
      FROM expressions ORDER BY created_ms DESC,rowid DESC`).all<{suggestions:string|null}>();
    return Response.json(results.map(row => ({...row,suggestions:row.suggestions && JSON.parse(row.suggestions)})));
  }
  if (action === "save") {
    if (!Array.isArray(entries) || !entries.length || entries.length > 50) return bad();
    let statements;
    try { statements = entries.map(entry => insert(db,entry)); } catch { return bad(); }
    const results = await db.batch(statements);
    return Response.json({added:results.reduce((n,row) => n+row.meta.changes,0)});
  }
  if (typeof id !== "string" || !id || id.length > 64) return bad();
  if (action === "delete") {
    await db.prepare("DELETE FROM expressions WHERE id=?").bind(id).run();
    return new Response(null,{status:204});
  }
  if (action === "focus" && typeof index === "number" && Number.isInteger(index) && index >= 0 && index < 6 && typeof focus === "boolean") {
    const path = "$.terms["+index+"]";
    const result = await db.prepare(`UPDATE expressions SET suggestions=json_set(suggestions,?,json(?))
      WHERE id=? AND json_type(suggestions,?)='object'`).bind(path+".focus",String(focus),id,path).run();
    return result.meta.changes ? new Response(null,{status:204}) : stale();
  }
  if (action !== "generate") return bad();
  if (!model) return new Response(null,{status:503});
  const input = await db.prepare("SELECT english,context,notes FROM expressions WHERE id=? AND suggestions IS NULL")
    .bind(id).first<{english:string;context:string;notes:string}>();
  if (!input) return stale();
  let output;
  try { output = suggestions(await translate(model,input)); } catch { return new Response(null,{status:502}); }
  const saved = await db.prepare("UPDATE expressions SET suggestions=? WHERE id=? AND suggestions IS NULL")
    .bind(JSON.stringify(output),id).run();
  return saved.meta.changes ? Response.json(output) : stale();
}
