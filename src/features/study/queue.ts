import { createEmptyCard, fsrs, type Card } from "ts-fsrs";

export type Note = {
  ja: string;
  target: string;
  definition: string;
  audio: string;
  image: string;
};

export type Item = {
  id: string;
  note: Note;
  added: number;
  introduced?: number;
  schedule: Card;
};

export const scheduler = fsrs({ enable_fuzz: false });
export const limit = 15;

export function createItem(note: Note, id: string, added: number): Item {
  return { id, note, added, schedule: createEmptyCard(new Date(added)) };
}

export function queue(items: Item[], now: Date) {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  const introduced = items.filter((i) => i.introduced !== undefined && i.introduced >= +day).length;
  const pending = items.filter((i) => i.introduced !== undefined)
    .sort((a, b) => +a.schedule.due - +b.schedule.due);
  const due = pending.filter((i) => i.schedule.due <= now);
  const fresh = items.filter((i) => i.introduced === undefined)
    .sort((a, b) => a.added - b.added);
  const available = Math.min(fresh.length, Math.max(0, limit - introduced));
  const first = due[0] ?? (available ? fresh[0] : undefined);
  const tomorrow = new Date(day);
  tomorrow.setDate(day.getDate() + 1);
  const next = pending[due.length]?.schedule.due;
  const wake = fresh.length && (!next || tomorrow < next) ? tomorrow : next;
  return { first, due: due.length, available, introduced, wake, total: items.length };
}

export function interval(ms: number) {
  if (ms < 3600000) return Math.max(1, Math.round(ms / 60000)) + "m";
  if (ms < 86400000) return Math.round(ms / 3600000) + "h";
  return Math.round(ms / 86400000) + "d";
}
