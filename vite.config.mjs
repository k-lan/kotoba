import { progress, profile, sources, practice, forms } from "./worker/explorer.ts";
import { ingest, insight } from "./worker/intelligence.ts";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";

import { readFileSync } from "node:fs";
import { text } from "node:stream/consumers";
import { createEmptyCard, generatorParameters } from "ts-fsrs";
import { database } from "./tests/database.mjs";
import { edit, home, rate, stats, today, undo } from "./worker/study.ts";

function localStudy(server) {
  const db = database();
  for (const name of ["0001_study","0003_fsrs","0005_lookup","0006_review_time"])
    db.sql.exec(readFileSync("migrations/"+name+".sql","utf8"));
  db.sql.prepare("INSERT INTO fsrs_models VALUES('local','FSRS-6',?,'{}')").run(JSON.stringify(generatorParameters().w));
  for (const [word,reading,suffix] of [["朝","あさ","になった。"],["雨","あめ","が降っている。"]]) {
    const detail = [word,reading,"","","",""];
    db.sql.prepare("INSERT INTO vocabulary VALUES(?,?,?,'')").run(word,word,reading);
    db.sql.prepare("INSERT INTO cards(id,sentence,target,created_ms) VALUES(?,?,?,0)").run(word,word+suffix,word);
    db.sql.prepare("INSERT INTO schedules VALUES(?,'reading',0,1,?,0)").run(word,JSON.stringify(createEmptyCard(new Date(1))));
    db.sql.prepare("INSERT INTO lookup_details VALUES(?,?)").run(word,JSON.stringify([[detail,suffix],[detail]]));
  }
  db.sql.exec(readFileSync("migrations/0007_intelligence.sql","utf8"));
  db.sql.exec(readFileSync("migrations/0008_evidence.sql","utf8"));
  const routes = new Map([
    ["/api/events",ingest],["/api/word",insight],
    ["/api/progress",progress],
    ["/api/forms",forms],
    ["/api/practice",practice],
    ["/api/profile",profile],
    ["/api/sources",sources],
    ["/api/home",home],["/api/today",today],["/api/rate",rate],["/api/stats",stats],["/api/undo",undo],["/api/edit",edit],
    ["/api/words",() => Response.json(db.sql.prepare("SELECT id,term word,reading,source_status status FROM vocabulary").all())],
    ["/logout",() => new Response(null,{status:204})],
  ]);
  server.middlewares.use(async (req,res,next) => {
    const handle = routes.get(req.url);
    if (!handle || req.method !== "POST") return next();
    try {
      const response = await handle(db,new Request("http://localhost"+req.url,{method:"POST",body:await text(req)}));
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(await response.text());
    } catch (error) { next(error); }
  });
}

export default ({mode}) => mode === "release" ? {plugins:[cloudflare()],publicDir:false} : {
  root: "src",
  build: { outDir:"../dist",emptyOutDir:true },
  plugins: [tailwindcss(), {name:"local-study",apply:"serve",configureServer:localStudy}],
  server: {
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        "**/private/**",
        "**/imports/**",
        "**/.dev.vars*",
      ],
    },
  },
};
