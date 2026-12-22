import { api, pagePaths } from "../src/contracts.ts";
import { guardPreview, previewData } from "./preview.ts";
import { readKey, type StoredKeys } from "./keys.ts";
import { active } from "./daily.ts";
import { generated } from "./generated.ts";
import { quickTranslation, translationModel } from "./translate.ts";
import { subtitleBreaks, transcribe } from "./subtitles.ts";
import { chooseWords } from "./words.ts";
import { expressions } from "./expressions.ts";
import { chooseWord, examples, progress, profile } from "./explorer.ts";
import { create, dictionaryTarget, savedCards, undoCreation } from "./create.ts";
import { dictionaryHistory, ingest, insight } from "./intelligence.ts";
import { authenticate, logout, origin, session } from "./auth.ts";
import { edit, home, media, rate, stats, today, undo } from "./study.ts";

export interface Env extends StoredKeys {
  AI?: Ai;
  ANTHROPIC_MODEL?: string;
  AZURE_SPEECH_REGION?: string;
  ASSETS: Fetcher;
  DB: D1Database;
  MEDIA: R2Bucket;
}
declare const FILES: Record<string,string>;

function asset(path: string) {
  const content = FILES[path];
  if (typeof content !== "string") return new Response(null,{status:404});
  const type = path.endsWith(".json") ? "application/json" : path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : "text/html";
  return new Response(content,{headers:{"Content-Type":type+"; charset=utf-8"}});
}

type Guard = () => Response | undefined | Promise<Response | undefined>;

async function route(request: Request, env: Env, guard?: Guard) {
  const {DB,MEDIA,ASSETS} = env;
  const url = new URL(request.url);
  const path = url.pathname;
  if (guard) {
    const refusal = await guard();
    if (refusal) return refusal;
  } else if (url.origin !== origin) return new Response(null,{status:404});
  if (request.method === "POST") {
    const keyed = guard && request.headers.has("Authorization") && !request.headers.has("Origin");
    if (keyed && env.PREVIEW_KEY && path === "/preview/data") return previewData(request, DB, MEDIA);
    if (!keyed && request.headers.get("Origin") !== url.origin) return new Response(null,{status:403});
    if (path === "/auth" && !guard) {
      if (Number(request.headers.get("content-length")) > 32768) return new Response(null,{status:413});
      return authenticate(request, DB);
    }
  } else if (request.method !== "GET" && request.method !== "HEAD") return new Response(null,{status:405});
  if (!guard) {
    if (path === "/desktop" && request.method === "GET") return asset("/login.html");
    if (path === "/login.js") return asset(path);
  }
  const page = pagePaths.includes(path);
  if (!guard && !await session(request, DB)) {
    return page ? asset("/login.html") : new Response(null,{status:401});
  }
  if (request.method === "POST") {
    if (path === api.logout) return logout(request, DB);
    if (path === api.translate) return quickTranslation(env.AI, request);
    if (path === api.speech) {
      const key = await readKey(env, "AZURE_KEY");
      return transcribe(key ? { ...env, AZURE_SPEECH_KEY: key } : {}, request);
    }
    if (path === api.subtitleBreaks) return subtitleBreaks(env.AI, request);
    if (path === api.wordSenses) {
      const key = await readKey(env, "GEMINI_KEY");
      return chooseWords(key ? { GEMINI_API_KEY: key } : {}, request);
    }
    if (path === api.expressions) {
      const key = await readKey(env, "ANTHROPIC_KEY");
      return expressions(DB, request, translationModel(key ? { ...env, ANTHROPIC_API_KEY: key } : {}));
    }
    if (path === api.dictionary) return dictionaryHistory(DB);
    if (path === api.events) return ingest(DB,request);
    if (path === api.examples) return examples(DB, request);
    if (path === api.word) return insight(DB,request);
    if (path === api.progress) return progress(DB);
    if (path === api.profile) return profile(DB,request);
    if (path === api.generated) return generated(env, request);
    if (path === api.home) return home(DB);
    if (path === api.stats) return stats(DB);
    if (path === api.today && url.searchParams.has("images")) {
      const { results } = await DB.prepare(`SELECT c.image_key name FROM schedules s JOIN cards c ON c.id=s.card_id
        WHERE ${active("s")} AND s.due_ms<=? AND c.image_key<>'' ORDER BY s.due_ms,s.card_id`)
        .bind(Date.now()).all<{ name: string }>();
      return Response.json(results.map(r => r.name));
    }
    if (path === api.today) return today(DB);
    if (path === api.undoCreation) return undoCreation(DB,MEDIA,request);
    if (path === api.cards) return savedCards(DB,url);
    if (path === api.create) return create(DB,MEDIA,request,ASSETS);
    if (path === api.edit) return edit(DB,request);
    if (path === api.undo) return undo(DB,request);
    if (path === api.rate) return rate(DB,request);
    if (path === api.media) return media(DB,MEDIA,url.searchParams.get("name") ?? "");
    if (path === api.wordChoice) return chooseWord(DB, request, async term =>
      ASSETS ? (await dictionaryTarget(term, ASSETS, request.url))?.hit[2] ?? "" : "");
    if (path === api.words) {
      const { results } = await DB.prepare(`SELECT id,term word,reading,coalesce(m.status,source_status) status,m.rowid marked,detail,choice
        FROM vocabulary LEFT JOIN lookup_details USING(id)
        LEFT JOIN vocabulary_choices c ON c.word_id=id LEFT JOIN word_marks m ON m.word_id=id ORDER BY term`).all();
      return Response.json(results);
    }
  }
  if (path.startsWith("/assets/") && request.method !== "POST") {
    const response = await ASSETS.fetch(request);
    return new Response(response.body, response);
  }
  return asset(page ? "/index.html" : path);
}

export async function serve(request: Request, env: Env, guard?: Guard) {
  const response = await route(request,env,guard).catch(() => new Response(null,{status:400}));
  response.headers.set("Cache-Control","private, no-store");
  response.headers.set("Content-Security-Policy","default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; media-src blob:; img-src blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  response.headers.set("Referrer-Policy","same-origin");
  response.headers.set("X-Content-Type-Options","nosniff");
  return response;
}

export default {
  fetch(request: Request, env: Env) {
    if (!env.PREVIEW_KEY || new URL(request.url).origin === origin) return serve(request, env);
    return serve(request, env, async () => guardPreview(request, await readKey(env, "PREVIEW_KEY"), () => asset("/preview.html")));
  },
};
