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
  suspended?: boolean;
  schedule: Card;
};

export const scheduler = fsrs({ enable_fuzz: false });
export const limit = 15;
let fitted: typeof scheduler | undefined;

export function configure(weights: number[]) {
  if (weights.length !== 21 || !weights.every(Number.isFinite))
    throw new Error("Invalid FSRS-6 weights");
  fitted = fsrs({ enable_fuzz: false, w: weights });
}

export function schedulerFor(item: Item) {
  if (!item.id.startsWith("anki:")) return scheduler;
  if (!fitted) throw new Error("Open this collection with pnpm study");
  return fitted;
}

export function createItem(note: Note, id: string, added: number): Item {
  return { id, note, added, schedule: createEmptyCard(new Date(added)) };
}

export function queue(items: Item[], now: Date) {
  const active = items.filter(i => !i.suspended);
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  const introduced = items.filter((i) => i.introduced !== undefined && i.introduced >= +day).length;
  const pending = active.filter((i) => i.introduced !== undefined)
    .sort((a, b) => +a.schedule.due - +b.schedule.due);
  const due = pending.filter((i) => i.schedule.due <= now)
    .map(item => ({
      item,
      priority: item.schedule.state === 2
        ? schedulerFor(item).get_retrievability(item.schedule, now, false)
        : -1,
    }))
    .sort((a,b) => a.priority - b.priority || +a.item.schedule.due - +b.item.schedule.due);
  const fresh = active.filter((i) => i.introduced === undefined)
    .sort((a, b) => a.added - b.added);
  const available = Math.min(fresh.length, Math.max(0, limit - introduced));
  const [first, ...upcoming] = [...due.slice(0,3).map(entry => entry.item), ...fresh.slice(0, Math.min(3, available))].slice(0,3);
  const tomorrow = new Date(day);
  tomorrow.setDate(day.getDate() + 1);
  const next = pending[due.length]?.schedule.due;
  const wake = fresh.length && (!next || tomorrow < next) ? tomorrow : next;
  return { first, upcoming, due: due.length, available, introduced, wake, total: items.length };
}

export function interval(ms: number) {
  if (ms < 3600000) return Math.max(1, Math.round(ms / 60000)) + "m";
  if (ms < 86400000) return Math.round(ms / 3600000) + "h";
  return Math.round(ms / 86400000) + "d";
}
