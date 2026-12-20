import { readFileSync } from "node:fs";
import { memoryD1 } from "../tools/dev/d1.mjs";

export function database() {
  const db = memoryD1();
  db.sql.exec(readFileSync("migrations/0004_host.sql", "utf8"));
  return db;
}
