import { openDB, type DBSchema } from "idb";
import { configure, createItem, schedulerFor, type Item, type Note } from "./queue.ts";

export type Grade = 1 | 2 | 3 | 4;

interface Study extends DBSchema {
  cards: { key: string; value: Item };
  media: { key: string; value: File };
  reviews: {
    key: string;
    value: {
      id: string;
      cardId: string;
      skill: "listening" | "reading";
      reviewed: number | null;
      undoneReview?: number;
      rating: Grade;
      elapsedMs?: number;
      before: Item["schedule"];
      after: Item["schedule"];
    };
    indexes: { reviewed: number };
  };
}

const db = openDB<Study>("kotoba-study", 1, {
  upgrade(database) {
    database.createObjectStore("cards", { keyPath: "id" });
    database.createObjectStore("media");
    database.createObjectStore("reviews", { keyPath: "id" })
      .createIndex("reviewed", "reviewed");
  },
});

async function identity(note: Note) {
  const bytes = new TextEncoder().encode(JSON.stringify([note.ja, note.target, note.audio, note.image]));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
}

export async function save(notes: readonly Note[], media: ReadonlyMap<string, File>) {
  const ids = await Promise.all(notes.map(identity));
  const tx = (await db).transaction(["cards", "media"], "readwrite");
  const cards = tx.objectStore("cards");
  const files = tx.objectStore("media");
  const existing = new Set(await cards.getAllKeys());
  let added = 0;
  const now = Date.now();
  const writes = [];
  for (const [index, id] of ids.entries()) {
    const note = notes[index];
    if (!note) continue;
    if (!existing.has(id)) {
      writes.push(cards.add(createItem(note, id, now + index)));
      existing.add(id);
      added++;
    }
    for (const name of [note.audio, note.image]) {
      const file = media.get(name);
      if (file) writes.push(files.put(file, id + "/" + name));
    }
  }
  await Promise.all([...writes, tx.done]);
  return added;
}

export async function restore() {
  const response = await fetch("/__study/collection", { method: "POST" });
  if (!response.ok) throw new Error("Could not open local collection");
  const { cards, weights }: { cards: Item[]; weights: number[] } = await response.json();
  configure(weights);
  const tx = (await db).transaction("cards", "readwrite");
  const ids = new Set(await tx.store.getAllKeys());
  const writes = [];
  for (const card of cards) {
    if (ids.has(card.id)) continue;
    const state = card.schedule;
    state.due = new Date(state.due);
    if (state.last_review) state.last_review = new Date(state.last_review);
    writes.push(tx.store.add(card));
  }
  await Promise.all([...writes, tx.done]);
}

export async function readMedia(item: Item) {
  const files = new Map<string, File>();
  for (const name of [item.note.audio, item.note.image]) {
    if (!name) continue;
    if (item.id.startsWith("anki:")) {
      const response = await fetch("/__study/media?name=" + encodeURIComponent(name), { method: "POST" });
      if (response.ok) {
        const blob = await response.blob();
        files.set(name, new File([blob], name, { type: blob.type }));
      }
      continue;
    }
    const file = await (await db).get("media", item.id + "/" + name);
    if (file) files.set(name, file);
  }
  return files;
}

export async function snapshot(now: Date) {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  const tx = (await db).transaction(["cards", "reviews"]);
  const [items, reviewed] = await Promise.all([
    tx.objectStore("cards").getAll(),
    tx.objectStore("reviews").index("reviewed").count(IDBKeyRange.lowerBound(+day)),
  ]);
  return { items, reviewed };
}

export async function grade(item: Item, rating: Grade, elapsedMs:number) {
  const tx = (await db).transaction(["cards", "reviews"], "readwrite");
  const cards = tx.objectStore("cards");
  const saved = await cards.get(item.id);
  if (!saved || saved.schedule.reps !== item.schedule.reps)
    throw new Error("This card changed in another tab. Reopen Today.");
  const now = new Date();
  const { card } = schedulerFor(saved).next(saved.schedule, now, rating);
  const id = crypto.randomUUID();
  await Promise.all([
    cards.put({ ...saved, schedule: card, introduced: saved.introduced ?? +now }),
    tx.objectStore("reviews").add({
      id,
      skill: saved.note.audio ? "listening" : "reading",
      cardId: saved.id,
      reviewed: +now, rating, elapsedMs, before: saved.schedule, after: card,
    }),
    tx.done,
  ]);
  return async () => {
    const change = (await db).transaction(["cards", "reviews"], "readwrite");
    const reviews = change.objectStore("reviews");
    const latest = await reviews.index("reviewed").openCursor(null, "prev");
    const current = await change.objectStore("cards").get(saved.id);
    if (latest?.value.id !== id || current?.schedule.reps !== card.reps)
      throw new Error("Review changed elsewhere. Reopen Today.");
    await Promise.all([
      change.objectStore("cards").put(saved),
      reviews.put({ ...latest.value, reviewed: null, undoneReview: +now }),
      change.done,
    ]);
  };
}
