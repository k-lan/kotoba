import { readFileSync } from "node:fs";
import { generatorParameters } from "ts-fsrs";
import { memoryD1 } from "../tools/dev/d1.mjs";

export function migrate(db, ...names) {
  for (const name of names) db.sql.exec(readFileSync("migrations/" + name + ".sql", "utf8"));
}

export function database(...names) {
  const db = memoryD1();
  migrate(db, "0004_host", ...names);
  return db;
}

export function addModel(db) {
  db.sql.prepare("INSERT INTO fsrs_models VALUES('sample','FSRS-6',?,'{}')").run(JSON.stringify(generatorParameters().w));
}
