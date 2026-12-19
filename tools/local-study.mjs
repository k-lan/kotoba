import { progress, profile, sources, practice, forms } from "../worker/explorer.ts";
import { readFileSync } from "node:fs";
import { createEmptyCard, generatorParameters } from "ts-fsrs";
import { database } from "../tests/database.mjs";
import { edit, home, media, rate, stats, today, undo } from "../worker/study.ts";
import { ingest, insight } from "../worker/intelligence.ts";
import { create } from "../worker/create.ts";

export function localStudy(server) {
  const db = database();
  for (const name of ["0001_study","0003_fsrs","0005_lookup","0006_review_time"])
    db.sql.exec(readFileSync("migrations/"+name+".sql","utf8"));
  db.sql.prepare("INSERT INTO fsrs_models VALUES('local','FSRS-6',?,'{}')").run(JSON.stringify(generatorParameters().w));
  for (const [word,reading,suffix] of [["朝","あさ","になった。"],["雨","あめ","が降っている。"]]) {
    const detail = [word,reading,"","","",""];
    db.sql.prepare("INSERT INTO vocabulary VALUES(?,?,?,'KNOWN')").run(word,word,reading);
    db.sql.prepare("INSERT INTO cards(id,sentence,target,created_ms) VALUES(?,?,?,0)").run(word,word+suffix,word);
    db.sql.prepare("INSERT INTO schedules VALUES(?,'reading',0,1,?,0)").run(word,JSON.stringify(createEmptyCard(new Date(1))));
    db.sql.prepare("INSERT INTO lookup_details VALUES(?,?)").run(word,JSON.stringify([[detail,suffix],[detail]]));
  }
  db.sql.exec(readFileSync("migrations/0007_intelligence.sql","utf8"));
  db.sql.exec(readFileSync("migrations/0008_evidence.sql","utf8"));
  const packs = new Map();
  const bucket = {
    put(key, bytes) { packs.set(key, bytes); },
    delete(key) { packs.delete(key); },
    get(key, {range}) {
      const pack = packs.get(key);
      return pack && {body:pack.slice(range.offset,range.offset+range.length)};
    },
  };
  server.httpServer?.once("close", () => db.sql.close());
  const routes = new Map([
    ["/api/home",home],["/api/today",today],["/api/rate",rate],["/api/stats",stats],["/api/undo",undo],["/api/edit",edit],
    ["/api/events",ingest],["/api/word",insight],
    ["/api/progress",progress],["/api/forms",forms],["/api/practice",practice],
    ["/api/profile",profile],["/api/sources",sources],
    ["/api/create", (db,request) => create(db,bucket,request)],
    ["/api/media", (db,request) => media(db,bucket,new URL(request.url).searchParams.get("name") ?? "")],
    ["/api/words",() => Response.json(db.sql.prepare("SELECT id,term word,reading,source_status status FROM vocabulary").all())],
    ["/logout",() => new Response(null,{status:204})],
  ]);
  server.middlewares.use(async (req,res,next) => {
    const handle = routes.get(req.url.split("?")[0]);
    if (!handle || req.method !== "POST") return next();
    try {
      const response = await handle(db,new Request("http://localhost"+req.url,{
        method: "POST", headers: req.headers, body: req, duplex: "half",
      }));
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) { next(error); }
  });
}
