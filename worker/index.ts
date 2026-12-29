import { api, pagePaths } from "../src/contracts.ts";
import { guardPreview, previewData } from "./preview.ts";
import { readKey } from "./keys.ts";
import { active } from "./daily.ts";
import { deleted } from "./deleted.ts";
import { generated, type Env as Bindings } from "./generated.ts";
import { quickTranslation, translationModel, subtitleModel } from "./translate.ts";
import { subtitleLines, transcribe } from "./subtitles.ts";
import { chooseWords } from "./words.ts";
import { expressions } from "./expressions.ts";
import { chooseWord, examples, progress, profile } from "./explorer.ts";
import { create, dictionaryTarget, savedCards, studying, undoCreation } from "./create.ts";
import { dictionaryHistory, ingest, insight, wordCards } from "./intelligence.ts";
import { authenticate, logout, origin, renew, session } from "./auth.ts";
import { edit, media, rate, stats, today, undo } from "./study.ts";
import { syncPhone } from "./phone.ts";
import { suggestions } from "./suggestions.ts";
import { empty, oversized, textType } from "./reply.ts";

export interface Env extends Bindings {
  AI?: Ai;
}
declare const FILES: Record<string,string>;
const icons = ["/favicon.ico", "/apple-touch-icon.png"];

function asset(path: string) {
  const content = FILES[path];
  if (typeof content !== "string") return empty(404);
  return new Response(content,{headers:{"Content-Type":textType(path)}});
}

type Guard = () => Response | undefined | Promise<Response | undefined>;

async function route(request: Request, env: Env, guard?: Guard) {
  const {DB,MEDIA,ASSETS} = env;
  const url = new URL(request.url);
  const path = url.pathname;
  if (guard) {
    const refusal = await guard();
    if (refusal) return refusal;
  } else if (url.origin !== origin) return empty(404);
  if (request.method === "POST") {
    const keyed = guard && request.headers.has("Authorization") && !request.headers.has("Origin");
    if (keyed && env.PREVIEW_KEY && path === "/preview/data") return previewData(request, DB, MEDIA);
    if (!keyed && request.headers.get("Origin") !== url.origin) return empty(403);
    if (path === "/auth" && !guard) {
      if (oversized(request, 32768)) return empty(413);
      return authenticate(request, DB);
    }
  } else if (request.method !== "GET" && request.method !== "HEAD") return empty(405);
  if (!guard) {
    if ((path === "/desktop" || path === "/phone") && request.method === "GET") return asset("/login.html");
    if (path === "/login.js") return asset(path);
  }
  if (icons.includes(path) && request.method !== "POST") {
    const { body, status } = await ASSETS.fetch(url);
    return new Response(body, { status, headers: { "Content-Type": "image/png" } });
  }
  const page = pagePaths.includes(path);
  if (!guard && !await session(request, DB)) {
    return page ? asset("/login.html") : empty(401);
  }
  if (request.method === "POST") {
    if (path === api.logout) return logout(request, DB);
    if (path === api.translate) return quickTranslation(env.AI, request);
    if (path === api.speech) return transcribe({ ...env, AZURE_SPEECH_KEY: await readKey(env, "AZURE_KEY") }, request);
    if (path === api.subtitleLines)
      return subtitleLines(subtitleModel({ ANTHROPIC_API_KEY: await readKey(env, "ANTHROPIC_KEY") }), request);
    if (path === api.wordSenses) return chooseWords({ GEMINI_API_KEY: await readKey(env, "GEMINI_KEY") }, request);
    if (path === api.expressions)
      return expressions(DB, request, translationModel({ ...env, ANTHROPIC_API_KEY: await readKey(env, "ANTHROPIC_KEY") }));
    if (path === api.dictionary) return dictionaryHistory(DB);
    if (path === api.events) return ingest(DB,request);
    if (path === api.examples) return examples(DB, request);
    if (path === api.word) return insight(DB,request);
    if (path === api.wordCards) return wordCards(DB,request);
    if (path === api.progress) return progress(DB);
    if (path === api.profile) return profile(DB,request);
    if (path === api.generated) return generated(env, request);
    if (path === api.deleted) return deleted(DB, request);
    if (path === api.suggestions) return suggestions(env, request);
    if (path === api.stats) return stats(DB);
    if (path === api.today && url.searchParams.has("images")) {
      const { results } = await DB.prepare(`SELECT c.image_key name FROM schedules s JOIN cards c ON c.id=s.card_id
        WHERE ${active("s")} AND s.due_ms<=? AND c.image_key<>'' ORDER BY s.due_ms,s.card_id`)
        .bind(Date.now()).all<{ name: string }>();
      return Response.json(results.map(r => r.name));
    }
    if (path === api.phone) {
      const response = await syncPhone(DB, request);
      if (!guard) await renew(request, response, DB);
      return response;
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
      const { results } = await DB.prepare(`SELECT id,term word,reading,
        CASE WHEN m.status IS NULL AND upper(source_status) NOT IN ('KNOWN','DECK','IGNORED') AND term IN (${studying})
          THEN 'DECK' ELSE coalesce(m.status,source_status) END status,m.rowid marked,detail,choice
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
  const response = await route(request,env,guard).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "";
    if (!message.startsWith("D1_ERROR")) return empty(400);
    console.error(`Database error on ${new URL(request.url).pathname}: ${message}`);
    return empty(503);
  });
  const hashed = response.ok && /^\/assets\/[\w.-]+-[\w-]{8,}\.(?:js|css)$/.test(new URL(request.url).pathname);
  response.headers.set("Cache-Control",hashed ? "private, max-age=31536000, immutable" : "private, no-store");
  response.headers.set("Content-Security-Policy","default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; media-src blob:; img-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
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
