import { fsrs, type Card, type Grade } from "ts-fsrs";

export type Scheduled = { id: string; due: number; state: string };
export type Scheduler = ReturnType<typeof scheduler>;

export const day = 86400000;

export function dayStart(now: number) {
  return Math.floor((now + 18000000) / day) * day - 18000000;
}

export const isFirstDay = (first: number | null, now: number) => first === null || first >= dayStart(now);

export function scheduler(weights: string) {
  return fsrs({ enable_fuzz: false, request_retention: 0.85, w: JSON.parse(weights) });
}

export function readState({ due, state }: Scheduled): Card {
  const card: Card = JSON.parse(state);
  card.due = new Date(due);
  if (card.last_review) card.last_review = new Date(card.last_review);
  return card;
}

export function advance(model: Scheduler, item: Scheduled, at: number, rating: Grade) {
  const before = readState(item);
  const { card: after, log } = model.next(before, new Date(at), rating);
  return { before, after, log };
}

function spread<T extends { fresh: boolean }>(ranked: T[], from: number) {
  const fresh = ranked.filter(item => item.fresh).values();
  const others = ranked.filter(item => !item.fresh).values();
  return ranked.flatMap((_, i) => {
    const [first, second] = (from + i) % 4 === 3 ? [fresh, others] : [others, fresh];
    const next = first.next();
    const { value } = next.done ? second.next() : next;
    return value ? [value] : [];
  });
}

export function rank<T extends Scheduled>(model: Scheduler, due: T[], now: number, done: number) {
  const scored = due.map(item => {
    const card = readState(item);
    const score = card.state === 2 ? model.get_retrievability(card, new Date(now), false) : card.state === 0 ? -1 : -2;
    return { item, score, fresh: card.state === 0 && item.id.startsWith("gen-") };
  });
  scored.sort((a, b) => a.score - b.score);
  return spread(scored, done).map(({ item }) => item);
}
