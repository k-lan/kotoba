import type { Furigana, PhoneCard, PhoneEvent, PhoneLibrary, PhoneRemoval, PhoneReply, PhoneSync } from "../contracts.ts";
import { cardText, cleanText, countReplay, frontText, newAttempt, promptFor, reviewTimer, type Attempt, type Prompt } from "../features/flashcards/shared.ts";
import { advance, dayStart, isFirstDay, rank, scheduler, type Scheduler } from "../features/study/shared.ts";

declare const newId: () => string;

export type ReviewCard = {
  key: string;
  audio: string;
  image: string;
  prompt: Prompt;
  before: string;
  word: string;
  after: string;
  sentence: string;
  target: string;
  definition: Furigana[];
  removable: boolean;
  markable: boolean;
};
export type ReviewState = {
  ready: boolean;
  card?: ReviewCard;
  shown: boolean;
  due: number;
  reviewed: number;
  wake: number | null;
  undoable: boolean;
  unsent: number;
};

export type Receipt = { skipped: number; complete: boolean };

type Entry = { event: PhoneEvent; at: number; card: PhoneCard };
type Saved = { library?: PhoneLibrary | undefined; entries: Entry[]; sent: number; last?: Entry | undefined };

const chunk = 20;
const session = newId();
const timer = reviewTimer(Date.now);
let saved: Saved = { entries: [], sent: 0 };
let cards = new Map<string, PhoneCard>();
let model: Scheduler | undefined;
let sending = 0;
let wordFirst = false;
let active = false;
let current: string | undefined;
let turn = 0;
let shown = false;
let silent = false;
let attempt: Attempt = newAttempt(session, "text", 0);

function apply(entry: Entry) {
  const { event, at } = entry;
  if (event.kind === "undo" || event.kind === "restore") {
    cards.set(entry.card.id, entry.card);
    return;
  }
  const card = cards.get(event.id);
  if (!card) return;
  entry.card = card;
  if (event.kind === "remove") cards.delete(event.id);
  else if (model) {
    const { after } = advance(model, card, at, event.rating);
    cards.set(card.id, { ...card, due: +after.due, state: JSON.stringify(after), first: card.first ?? at });
  }
}

function rebuild() {
  const { library, entries } = saved;
  model = library && scheduler(library.weights);
  cards = new Map(library?.cards.map(card => [card.id, card]));
  for (const entry of entries) {
    const { event } = entry;
    const target = event.kind === "undo" || event.kind === "restore"
      ? entries.find(({ event: { kind, eventId } }) => (kind === "grade" || kind === "remove") && eventId === event.eventId) : undefined;
    if (target) entry.card = target.card;
    apply(entry);
  }
}

function totals(now: number) {
  const start = dayStart(now);
  const fresh = saved.library && saved.library.at >= start;
  let reviewed = fresh ? saved.library?.reviewed ?? 0 : 0;
  let slots = fresh ? saved.library?.slots ?? 0 : 0;
  for (const { event: { kind }, at } of saved.entries) {
    if (at < start) continue;
    if (kind === "grade") reviewed++;
    else if (kind === "undo") reviewed--;
    else slots += kind === "remove" ? 1 : -1;
  }
  return { reviewed, slots };
}

function present(id: string | undefined) {
  current = id;
  turn++;
  shown = false;
  silent = false;
  const card = id === undefined ? undefined : cards.get(id);
  attempt = newAttempt(newId(), card ? prompt(card) : "text", Date.now());
  timer.reset(active);
}

const prompt = (card: PhoneCard) => promptFor(!!card.written, !!card.audio && !silent, wordFirst);

function face(card: PhoneCard, now: number): ReviewCard {
  const { target, parts } = cardText(card);
  const removable = card.id.startsWith("gen-");
  return {
    key: card.id + "-" + turn, audio: card.audio, image: card.image, prompt: prompt(card),
    ...frontText(card.ja, target, !!card.written, wordFirst),
    sentence: cleanText(card.ja), target: cleanText(target), definition: parts,
    removable, markable: removable && isFirstDay(card.first, now),
  };
}

export function open(text: string) {
  const next: Saved = JSON.parse(text);
  saved = next;
  sending = 0;
  rebuild();
  present(undefined);
}

export function save(): string {
  return JSON.stringify(saved);
}

export function state(): ReviewState {
  const now = Date.now();
  const { library, entries, sent, last } = saved;
  const { reviewed, slots } = totals(now);
  const due = [...cards.values()].filter(card => card.due <= now);
  if (!due.some(card => card.id === current)) {
    const next = model && rank(model, due, now, reviewed + slots)[0];
    if (next || current !== undefined) present(next?.id);
  }
  const card = current === undefined ? undefined : cards.get(current);
  const waits = [...cards.values()].map(card => card.due).concat(library?.wake ?? []).filter(at => at > now);
  return {
    ready: !!library, ...(card && { card: face(card, now) }), shown, due: due.length, reviewed,
    wake: waits.length ? Math.min(...waits) : null, undoable: !!last, unsent: entries.length - sent,
  };
}

export function setWordFirst(on: boolean) {
  if (wordFirst === on) return;
  wordFirst = on;
  if (!shown) present(current);
}

export function readInstead() {
  if (shown || silent) return;
  silent = true;
  attempt.prompt = "text";
}

export function resume() {
  if (!active && !shown && !timer.elapsed()) attempt.started = Date.now();
  active = true;
  timer.update(true);
}

export function pause() {
  active = false;
  timer.update(false);
}

export function heard() {
  if (!shown) attempt.heard = true;
}

export function replayed(seeking: boolean) {
  countReplay(attempt, shown, seeking);
}

export function flip() {
  if (current === undefined || shown) return;
  attempt.flipMs = timer.elapsed();
  shown = true;
}

function act(event: PhoneEvent, card: PhoneCard, at: number) {
  const entry: Entry = { event, at, card };
  apply(entry);
  saved.entries.push(entry);
  saved.last = entry;
  present(undefined);
}

export function grade(correct: boolean) {
  const card = current === undefined ? undefined : cards.get(current);
  if (!card || !shown) return;
  const now = Date.now();
  act({
    kind: "grade", eventId: newId(), id: card.id, at: now, rating: correct ? 3 : 1, elapsedMs: timer.finish(),
    evidence: { ...attempt, lookups: 0, ended: now, session, device: "phone" },
  }, card, now);
}

export function remove(removal: PhoneRemoval) {
  const card = current === undefined ? undefined : cards.get(current);
  if (card && shown) act({ kind: "remove", eventId: newId(), id: card.id, removal }, card, Date.now());
}

export function undo() {
  const { last, entries, sent } = saved;
  if (!last) return;
  saved.last = undefined;
  const at = entries.findIndex(({ event }) => event.eventId === last.event.eventId);
  if (at >= sent + sending) {
    entries.splice(at, 1);
    rebuild();
  } else {
    const { event } = last;
    const entry: Entry = {
      event: event.kind === "remove" ? { kind: "restore", eventId: event.eventId, removal: event.removal } : { kind: "undo", eventId: event.eventId },
      at: last.at, card: at < 0 ? last.card : entries[at]?.card ?? last.card,
    };
    apply(entry);
    entries.push(entry);
  }
  present(last.card.id);
}

export function request(library: boolean): string {
  const { entries, sent } = saved;
  const events = entries.slice(sent, sent + chunk).map(({ event }) => event);
  sending = events.length;
  return JSON.stringify({ events, library: library && sent + sending === entries.length } satisfies PhoneSync);
}

export function failed() {
  sending = 0;
}

export function receive(text: string): Receipt {
  const reply: PhoneReply = JSON.parse(text);
  saved.sent += sending;
  sending = 0;
  if (reply.library) {
    saved.library = reply.library;
    saved.entries.splice(0, saved.sent);
    saved.sent = 0;
    rebuild();
    if (current !== undefined && !cards.has(current)) present(undefined);
  }
  return { skipped: reply.skipped, complete: !!reply.library };
}

export function media(): string[] {
  const upcoming = [...cards.values()].sort((a, b) => a.due - b.due);
  return [...new Set(upcoming.flatMap(({ audio, image }) => [audio, image]).filter(Boolean))];
}
