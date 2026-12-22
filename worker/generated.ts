import { createEmptyCard } from "ts-fsrs";
import type { GeneratedAction, GeneratedCard, GeneratedState } from "../src/contracts.ts";
import { balance, enabled, ready, usable } from "./daily.ts";
import { learned } from "./explorer.ts";
import { readKey, type StoredKeys } from "./keys.ts";
import { check, grammatical, normalize, writeSentence } from "./sentence.ts";
import { speak } from "./speak.ts";
import { translationModel } from "./translate.ts";

export interface Env extends StoredKeys {
  ANTHROPIC_MODEL?: string;
  AZURE_SPEECH_REGION?: string;
  ASSETS: Fetcher;
  DB: D1Database;
  MEDIA: R2Bucket;
}

type Entry = [word: string, reading: string, meaning: string, spellings: string[]];
const perRun = 15;

async function digest(text: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, "0")).join("");
}

function event(db: D1Database, id: string, kind: string, payload: object) {
  return db.prepare("INSERT INTO observations(id,session,kind,at_ms,payload) VALUES(?,'generated',?,?,?)")
    .bind(id, kind, Date.now(), JSON.stringify(payload));
}

async function vocabulary(db: D1Database, words: Entry[]) {
  type Fields = { id: string; term: string; reading: string; status: string; choice: string | null };
  const { results: saved } = await db.prepare(`SELECT v.id,term,reading,upper(coalesce(m.status,source_status)) status,choice FROM vocabulary v
    LEFT JOIN word_marks m ON m.word_id=v.id LEFT JOIN vocabulary_choices c ON c.word_id=v.id`).all<Fields>();
  const { results: cards } = await db.prepare(`SELECT DISTINCT c.target term FROM cards c JOIN schedules s ON s.card_id=c.id
    WHERE c.target<>'' AND (s.suspended=0 OR (c.id GLOB 'gen-*' AND s.revision=0))`).all<{ term: string }>();
  const { results: events } = await db.prepare(`SELECT kind,payload->>'$.word' word,payload->>'$.ja' ja,at_ms at FROM observations
    WHERE kind IN ('generatedReject','generatedFailed')`).all<{ kind: string; word: string; ja: string | null; at: number }>();
  const { steady, struggling } = await learned(db);
  const known = new Set<string>();
  const taken = new Set(cards.map(row => normalize(row.term)));
  const waiting = new Set<string>();
  for (const { id, term, reading, status, choice } of saved) {
    const mastered = steady.has(id) || (status === "KNOWN" && !struggling.has(id));
    if (choice !== "exclude" && mastered) for (const form of [term, reading]) if (form) known.add(normalize(form));
    if (choice === "exclude" || steady.has(id) || ["KNOWN", "DECK", "IGNORED"].includes(status)) taken.add(normalize(term));
  }
  const rejected = new Map<string, string[]>();
  const failed = new Map<string, number>();
  for (const { kind, word, ja, at } of events) {
    if (kind === "generatedReject") rejected.set(word, [...rejected.get(word) ?? [], ja ?? ""]);
    else {
      failed.set(word, (failed.get(word) ?? 0) + 1);
      if (at > Date.now() - 86400000) waiting.add(word);
    }
  }
  for (const [word, sentences] of rejected) if (sentences.length >= 2) taken.add(normalize(word));
  for (const [word, count] of failed) if (count >= 3) taken.add(normalize(word));
  const unknown = new Set<string>();
  for (const [word, , , spellings] of words) {
    const forms = [word, ...spellings].map(normalize);
    if (forms.some(form => known.has(form))) for (const form of forms) known.add(form);
    else for (const form of forms) if (!grammatical(form)) unknown.add(form);
  }
  const left = words.filter(([word, , , spellings]) => !grammatical(word) && ![word, ...spellings].some(form => taken.has(normalize(form))) &&
    !(word.endsWith("する") && taken.has(normalize(word.slice(0, -2)))));
  return { known, unknown, rejected, left, open: left.filter(([word]) => !waiting.has(word)) };
}

async function save(env: Env, entry: Entry, attempt: number, written: { ja: string; en: string }, clip: { audio: ArrayBuffer; voice: string }) {
  const [word, reading, meaning] = entry;
  const { DB, MEDIA } = env;
  const id = "gen-" + await digest(word + "\n" + attempt);
  const token = crypto.randomUUID();
  const pack = "mining/" + token;
  const now = new Date();
  const definition = (reading === word ? "" : reading + "\n") + meaning + "\n\n" + written.en.trim();
  await MEDIA.put("v1/" + pack, clip.audio);
  try {
    await DB.batch([
      DB.prepare("INSERT INTO cards(id,sentence,target,definition,audio_key,created_ms) VALUES(?,?,?,?,?,?)")
        .bind(id, written.ja, word, definition, id + ".mp3", +now),
      DB.prepare("INSERT INTO schedules(card_id,skill,due_ms,state_json,suspended) VALUES(?,'listening',?,?,1)")
        .bind(id, +now, JSON.stringify(createEmptyCard(now))),
      DB.prepare("UPDATE contexts SET source='generated',raw=json_patch(raw,?) WHERE id=? AND card_id=?")
        .bind(JSON.stringify({ token, voice: clip.voice, targetReading: reading }), id, id),
      DB.prepare("INSERT INTO media(name,pack,start,bytes) VALUES(?,?,0,?)").bind(id + ".mp3", pack, clip.audio.byteLength),
    ]);
  } catch (error) {
    await MEDIA.delete("v1/" + pack);
    throw error;
  }
}

export async function make(env: Env, limit = perRun) {
  const { DB } = env;
  const result = { made: 0, failed: 0 };
  const spare = await DB.prepare(`SELECT count(*) n FROM cards c JOIN schedules s ON s.card_id=c.id WHERE ${usable}`).first<number>("n") ?? 0;
  const count = Math.min(limit, ready - spare);
  if (count <= 0) return result;
  const response = await env.ASSETS.fetch(new URL("https://assets.local/assets/frequency.json"));
  if (!response.ok) throw new Error("Word list unavailable");
  const { words } = await response.json<{ words: Entry[] }>();
  const { known, unknown, rejected, left, open } = await vocabulary(DB, words);
  if (!left.length) {
    await DB.prepare("INSERT OR IGNORE INTO observations(id,session,kind,at_ms,payload) VALUES('generatedFinished','generated','generatedFinished',?,'{}')")
      .bind(Date.now()).run();
    return result;
  }
  const [claude, azure] = await Promise.all([readKey(env, "ANTHROPIC_KEY"), readKey(env, "AZURE_KEY")]);
  const model = translationModel(claude ? { ...env, ANTHROPIC_API_KEY: claude } : {});
  if (!model || !azure) throw new Error("Provider keys are not configured");
  const voice = { ...env, AZURE_SPEECH_KEY: azure };

  async function compose([word, reading, meaning, spellings]: Entry) {
    if (!model) return { reason: "no model" };
    const avoid = new Set<string>();
    let reason = "";
    for (let i = 0; i < 3; i++) {
      const written = await writeSentence(model, { word, reading, meaning, avoid: [...avoid], previous: rejected.get(word) ?? [] });
      const verdict = check(written, [word, ...spellings], known, unknown);
      if (verdict.ok) return { written };
      reason = verdict.reason;
      for (const text of verdict.words) if (text.length > 1) avoid.add(text);
    }
    return { reason };
  }

  const pending = open.slice(0, count).values();
  let errors = 0;
  async function work() {
    for (const entry of pending) {
      if (errors >= 3) return;
      const [word] = entry;
      try {
        const { written, reason } = await compose(entry);
        if (written) {
          await save(env, entry, rejected.get(word)?.length ?? 0, written, await speak(voice, written.ja));
          result.made++;
        } else {
          await event(DB, crypto.randomUUID(), "generatedFailed", { word, reason }).run();
          result.failed++;
        }
      } catch (error) {
        console.error("A generated card failed: " + (error instanceof Error ? error.name : "unknown"));
        errors++;
        result.failed++;
      }
    }
  }
  await Promise.all(Array.from({ length: 5 }, work));
  return result;
}

export async function refill(env: Env) {
  if (await enabled(env.DB)) await make(env);
}

async function state(db: D1Database) {
  const [on, list] = await Promise.all([
    enabled(db),
    db.prepare(`SELECT c.id,c.sentence ja,c.target,c.definition,c.audio_key audio FROM cards c JOIN schedules s ON s.card_id=c.id
      WHERE ${usable} ORDER BY c.created_ms,c.rowid`).all<GeneratedCard>(),
  ]);
  return Response.json({ on, ready: list.results } satisfies GeneratedState);
}

type Previous = { card: string; word: string; ja: string; suspended: number; revision: number; due: number; wordId?: string; mark?: { status: string; after_seq: number } | null };

async function remove(db: D1Database, id: string, known: boolean) {
  const row = await db.prepare(`SELECT c.target word,c.sentence ja,s.suspended,s.revision,s.due_ms due FROM cards c JOIN schedules s ON s.card_id=c.id
    WHERE c.id=? AND c.id GLOB 'gen-*' AND (s.suspended=0 OR s.revision=0)`).bind(id).first<Omit<Previous, "card">>();
  if (!row) return new Response(null, { status: 409 });
  const previous: Previous = { card: id, ...row };
  const statements = [db.prepare("UPDATE schedules SET suspended=1,revision=revision+1 WHERE card_id=? AND revision=? AND suspended=?")
    .bind(id, row.revision, row.suspended)];
  if (known) {
    const term = await db.prepare("SELECT id FROM vocabulary WHERE term=? ORDER BY rowid LIMIT 1").bind(row.word).first<string>("id");
    previous.wordId = term ?? "generated:" + row.word;
    previous.mark = await db.prepare("SELECT status,after_seq FROM word_marks WHERE word_id=?").bind(previous.wordId).first() ?? null;
    statements.push(
      db.prepare("INSERT OR IGNORE INTO vocabulary(id,term,reading,source_status) VALUES(?,?,'','UNKNOWN')").bind(previous.wordId, row.word),
      db.prepare("INSERT OR REPLACE INTO word_marks(word_id,status,after_seq) VALUES(?,'KNOWN',coalesce((SELECT max(seq) FROM reviews),0))").bind(previous.wordId),
    );
  }
  const eventId = crypto.randomUUID();
  await db.batch([...statements, event(db, eventId, known ? "generatedKnown" : "generatedReject", previous)]);
  await balance(db);
  return Response.json({ eventId });
}

async function restore(db: D1Database, eventId: string) {
  const payload = await db.prepare("SELECT payload FROM observations WHERE id=? AND kind IN ('generatedKnown','generatedReject')").bind(eventId).first<string>("payload");
  if (!payload) return new Response(null, { status: 409 });
  const { card, suspended, revision, due, wordId, mark }: Previous = JSON.parse(payload);
  await db.batch([
    db.prepare("UPDATE schedules SET suspended=?,revision=?,due_ms=? WHERE card_id=? AND suspended=1 AND revision=?")
      .bind(suspended, revision, due, card, revision + 1),
    ...(wordId ? [mark
      ? db.prepare("UPDATE word_marks SET status=?,after_seq=? WHERE word_id=?").bind(mark.status, mark.after_seq, wordId)
      : db.prepare("DELETE FROM word_marks WHERE word_id=?").bind(wordId)] : []),
    db.prepare("DELETE FROM observations WHERE id=?").bind(eventId),
  ]);
  return new Response(null, { status: 204 });
}

export async function generated(env: Env, request: Request) {
  if (Number(request.headers.get("Content-Length")) > 1024) return new Response(null, { status: 413 });
  const body = await request.json<GeneratedAction>().catch(() => null);
  const db = env.DB;
  switch (body?.action) {
    case "state": return state(db);
    case "switch":
      if (typeof body.on !== "boolean") break;
      await event(db, crypto.randomUUID(), "generatedCards", { on: body.on }).run();
      if (body.on) await balance(db);
      return state(db);
    case "celebrated":
      await event(db, crypto.randomUUID(), "generatedCelebrated", {}).run();
      return new Response(null, { status: 204 });
    case "make": return make(env, 5).then(result => Response.json(result), () => new Response(null, { status: 503 }));
    case "known":
    case "reject":
      if (typeof body.id === "string") return remove(db, body.id, body.action === "known");
      break;
    case "restore":
      if (typeof body.eventId === "string") return restore(db, body.eventId);
  }
  return new Response(null, { status: 400 });
}
