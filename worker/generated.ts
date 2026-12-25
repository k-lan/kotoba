import { kana, type GeneratedAction, type GeneratedCard, type GeneratedState } from "../src/contracts.ts";
import { balance, day, enabled, ready, usable } from "./daily.ts";
import { cardRows } from "./create.ts";
import { learned } from "./explorer.ts";
import { arrange, costs, type Entry, kanji, stock } from "./order.ts";
import { readKey, type StoredKeys } from "./keys.ts";
import { check, grammatical, writeSentence } from "./sentence.ts";
import { speak } from "./speak.ts";
import { translationModel } from "./translate.ts";
import { digest, empty, oversized } from "./reply.ts";

export interface Env extends StoredKeys {
  ANTHROPIC_MODEL?: string;
  AZURE_SPEECH_REGION?: string;
  ASSETS: Fetcher;
  DB: D1Database;
  MEDIA: R2Bucket;
}

const perRun = 10;

function event(db: D1Database, id: string, kind: string, payload: object) {
  return db.prepare("INSERT OR IGNORE INTO observations(id,session,kind,at_ms,payload) VALUES(?,'generated',?,?,?)")
    .bind(id, kind, Date.now(), JSON.stringify(payload));
}

function related(word: string, spellings: string[]) {
  const [, verb, adverb, until, asked, polite] = word.match(/^(.+)する$|^(.{2,})に$|^(.+)まで$|^(どこ|なぜ|いつ|誰)か$|^[おご]([一-龯々].*)$/) ?? [];
  return [verb, adverb, until, asked, polite].filter(part => part !== undefined)
    .concat([word, ...spellings].filter(form => kanji.test(form)).flatMap(form => ["お" + form, "ご" + form]));
}

async function learnedWords(db: D1Database, words: Entry[]) {
  type Fields = { id: string; term: string; reading: string; status: string; choice: string | null };
  const { results: saved } = await db.prepare(`SELECT v.id,term,reading,upper(coalesce(m.status,source_status)) status,choice FROM vocabulary v
    LEFT JOIN word_marks m ON m.word_id=v.id LEFT JOIN vocabulary_choices c ON c.word_id=v.id`).all<Fields>();
  const { results: cards } = await db.prepare(`SELECT DISTINCT c.target term FROM cards c JOIN schedules s ON s.card_id=c.id
    WHERE c.target<>'' AND (s.suspended=0 OR (c.id GLOB 'gen-*' AND s.revision=0))`).all<{ term: string }>();
  const { results: events } = await db.prepare(`SELECT kind,payload->>'$.word' word,payload->>'$.ja' ja,at_ms at FROM observations
    WHERE kind IN ('generatedReject','generatedFailed','cardDeleted')`).all<{ kind: string; word: string; ja: string | null; at: number }>();
  const { steady, struggling } = await learned(db);
  const known = new Set<string>();
  const taken = new Set(cards.map(row => kana(row.term)));
  const waiting = new Set<string>();
  for (const { id, term, reading, status, choice } of saved) {
    const mastered = steady.has(id) || (status === "KNOWN" && !struggling.has(id));
    if (choice !== "exclude" && mastered) for (const form of [term, reading]) if (form) known.add(kana(form));
    if (choice === "exclude" || steady.has(id) || ["KNOWN", "DECK", "IGNORED"].includes(status)) taken.add(kana(term));
  }
  const rejected = new Map<string, string[]>();
  const failed = new Map<string, number>();
  for (const { kind, word, ja, at } of events) {
    if (kind === "cardDeleted") taken.add(kana(word));
    else if (kind === "generatedReject") rejected.set(word, [...rejected.get(word) ?? [], ja ?? ""]);
    else {
      failed.set(word, (failed.get(word) ?? 0) + 1);
      if (at > Date.now() - day) waiting.add(word);
    }
  }
  for (const [word, sentences] of rejected) if (sentences.length >= 2) taken.add(kana(word));
  for (const [word, count] of failed) if (count >= 3) taken.add(kana(word));
  const unknown = new Set<string>();
  for (const [word, , , spellings] of words) {
    const forms = [word, ...spellings].map(kana);
    if (forms.some(form => known.has(form))) for (const form of forms) known.add(form);
    else for (const form of forms) if (!grammatical(form)) unknown.add(form);
  }
  const has = (form: string) => taken.has(kana(form));
  const left = words.filter(([word, , , spellings]) => !grammatical(word) && ![word, ...spellings].some(has) && !related(word, spellings).some(has));
  return { known, taken, unknown, rejected, left, open: left.filter(([word]) => !waiting.has(word)) };
}

async function save(env: Env, entry: Entry, attempt: number, ja: string, clip: { audio: ArrayBuffer; voice: string }) {
  const [word, reading, meaning] = entry;
  const { DB, MEDIA } = env;
  const id = "gen-" + await digest(word + "\n" + attempt);
  const token = crypto.randomUUID();
  const pack = "mining/" + token;
  const definition = (reading === word ? "" : reading + "\n") + meaning;
  await MEDIA.put("v1/" + pack, clip.audio);
  try {
    await DB.batch([
      ...cardRows(DB, id, { ja, target: word, definition, audio: id + ".wav" }, "listening", "generated",
        { token, voice: clip.voice, targetReading: reading }, 1),
      DB.prepare("INSERT INTO media(name,pack,start,bytes) VALUES(?,?,0,?)").bind(id + ".wav", pack, clip.audio.byteLength),
    ]);
  } catch (error) {
    await MEDIA.delete("v1/" + pack);
    throw error;
  }
}

async function waiting(db: D1Database) {
  return await db.prepare(`SELECT count(*) n FROM cards c JOIN schedules s ON s.card_id=c.id WHERE ${usable}`).first<number>("n") ?? 0;
}

async function wordList(env: Env) {
  const own = await env.MEDIA.get("lists/words.json");
  if (own) return (await own.json<{ words: Entry[] }>()).words;
  const response = await env.ASSETS.fetch(new URL("https://assets.local/assets/frequency.json"));
  if (!response.ok) throw new Error("Word list unavailable");
  return (await response.json<{ words: Entry[] }>()).words;
}

export async function make(env: Env, limit = perRun) {
  const words = await wordList(env);
  const vocabulary = await learnedWords(env.DB, words);
  const order = costs(words, new Set([...vocabulary.known, ...vocabulary.taken]));
  const result = await write(env, vocabulary, order, limit);
  await arrange(env.DB, order, translationModel({ ANTHROPIC_API_KEY: await readKey(env, "ANTHROPIC_KEY") }, "claude-sonnet-5-6"));
  return result;
}

async function write(env: Env, { known, unknown, rejected, left, open }: Awaited<ReturnType<typeof learnedWords>>, order: ReturnType<typeof costs>, limit: number) {
  const { DB } = env;
  const result = { made: 0, failed: 0 };
  if (!left.length) {
    await event(DB, "generatedFinished", "generatedFinished", {}).run();
    return result;
  }
  const queue = open.map(entry => ({ entry, cost: order.cost(entry[0]) })).sort((a, b) => a.cost - b.cost);
  const next = queue[0]?.cost ?? Infinity;
  const ahead = (await stock(DB)).filter(card => order.cost(card.word) < next).length;
  const count = Math.min(limit, ready - ahead);
  if (count <= 0) return result;
  const [claude, gemini] = await Promise.all([readKey(env, "ANTHROPIC_KEY"), readKey(env, "GEMINI_KEY")]);
  const model = translationModel({ ...env, ANTHROPIC_API_KEY: claude });
  if (!model || !gemini) throw new Error("Provider keys are not configured");

  async function compose([word, reading, meaning, spellings, , mostlyWritten]: Entry) {
    if (!model) return { reason: "no model" };
    const avoid = new Set<string>();
    let reason = "";
    for (let i = 0; i < 5; i++) {
      const written = await writeSentence(model, { word, reading, meaning, style: mostlyWritten ? "written" : "spoken", avoid: [...avoid], previous: rejected.get(word) ?? [] });
      const verdict = check(written, [word, ...spellings], known, unknown);
      if (verdict.ok) return { written };
      reason = verdict.reason;
      for (const text of verdict.words) if (text.length > 1) avoid.add(text);
    }
    return { reason };
  }

  const pending = queue.slice(0, count).map(({ entry }) => entry).values();
  let errors = 0;
  async function work() {
    for (const entry of pending) {
      if (errors >= 3) return;
      const [word] = entry;
      try {
        const { written, reason } = await compose(entry);
        if (written) {
          await save(env, entry, rejected.get(word)?.length ?? 0, written.ja, await speak(gemini, { ...written, text: written.ja }));
          result.made++;
        } else {
          await event(DB, crypto.randomUUID(), "generatedFailed", { word, reason }).run();
          console.log(`No generated card for ${word}: ${reason}`);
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
  try {
    if (!await enabled(env.DB)) return console.log("Hourly cards: switched off");
    const { made, failed } = await make(env);
    console.log(`Hourly cards: ${made} made, ${failed} failed, ${await waiting(env.DB)} of ${ready} waiting`);
  } catch (error) {
    console.error("Hourly cards stopped: " + (error instanceof Error ? error.message : "unknown"));
    throw error;
  }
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

export async function remove(db: D1Database, id: string, known: boolean, eventId: string = crypto.randomUUID()) {
  const row = await db.prepare(`SELECT c.target word,c.sentence ja,s.suspended,s.revision,s.due_ms due FROM cards c JOIN schedules s ON s.card_id=c.id
    WHERE c.id=? AND c.id GLOB 'gen-*' AND (s.suspended=0 OR s.revision=0)`).bind(id).first<Omit<Previous, "card">>();
  if (!row) return empty(409);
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
  await db.batch([...statements, event(db, eventId, known ? "generatedKnown" : "generatedReject", previous)]);
  await balance(db);
  return Response.json({ eventId });
}

export async function restore(db: D1Database, eventId: string) {
  const payload = await db.prepare("SELECT payload FROM observations WHERE id=? AND kind IN ('generatedKnown','generatedReject')").bind(eventId).first<string>("payload");
  if (!payload) return empty(409);
  const { card, suspended, revision, due, wordId, mark }: Previous = JSON.parse(payload);
  await db.batch([
    db.prepare("UPDATE schedules SET suspended=?,revision=?,due_ms=? WHERE card_id=? AND suspended=1 AND revision=?")
      .bind(suspended, revision, due, card, revision + 1),
    ...(wordId ? [mark
      ? db.prepare("UPDATE word_marks SET status=?,after_seq=? WHERE word_id=?").bind(mark.status, mark.after_seq, wordId)
      : db.prepare("DELETE FROM word_marks WHERE word_id=?").bind(wordId)] : []),
    db.prepare("DELETE FROM observations WHERE id=?").bind(eventId),
  ]);
  return empty(204);
}

export async function generated(env: Env, request: Request) {
  if (oversized(request, 1024)) return empty(413);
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
      return empty(204);
    case "make": return make(env, 5).then(result => Response.json(result), () => empty(503));
    case "known":
    case "reject":
      if (typeof body.id === "string") return remove(db, body.id, body.action === "known");
      break;
    case "restore":
      if (typeof body.eventId === "string") return restore(db, body.eventId);
  }
  return empty(400);
}
