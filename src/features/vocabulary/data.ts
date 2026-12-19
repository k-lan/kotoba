import { openDB, type DBSchema } from "idb";
import type { mapWords } from "./parse.ts";

type Words = ReturnType<typeof mapWords>;
interface Vocabulary extends DBSchema {
  snapshots: { key: string; value: Words };
}

const db = openDB<Vocabulary>("kotoba-vocabulary", 1, {
  upgrade(database) {
    database.createObjectStore("snapshots");
  },
});

export async function load() {
  return (await db).get("snapshots", "current");
}

export async function save(words: Words) {
  await (await db).put("snapshots", words, "current");
}
