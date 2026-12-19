import { readFileSync } from "node:fs";
import { database as sqlite } from "../tools/sqlite.mjs";

export function database() {
  const db = sqlite();
  db.sql.exec(readFileSync("migrations/0004_host.sql", "utf8"));
  return db;
}
