import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { previews } from "../../../previews.ts";
import { studyFixture } from "../study.mjs";

const run = (output, args) => {
  const { status, stdout } = spawnSync(resolve("node_modules/.bin/cf"), args, { stdio: ["inherit", output, "inherit"], encoding: "utf8" });
  if (status !== 0) throw new Error("cf " + args.slice(0, 3).join(" ") + " failed");
  return stdout;
};
const cf = (...args) => run("pipe", args);
const quote = value => typeof value === "number" ? String(value) : value === null ? "NULL" : "'" + value.replaceAll("'", "''") + "'";

export function sampleRows() {
  const fixture = studyFixture({ sample: true });
  const skipped = ["owner", "sessions", "invitation", "challenges"];
  try {
    return fixture.DB.sql.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all()
      .filter(({ name }) => !skipped.includes(name))
      .flatMap(({ name }) => fixture.DB.sql.prepare(`SELECT * FROM ${name}`).all()
        .map(row => `INSERT OR REPLACE INTO ${name}(${Object.keys(row).join(",")}) VALUES(${Object.values(row).map(quote).join(",")})`));
  } finally { fixture.close(); }
}

if (import.meta.main) {
  const id = previews.database;
  if (JSON.parse(cf("d1", "get", id)).name !== "kotoba-preview") throw new Error("Expected kotoba-preview");
  run("inherit", ["d1", "migrations", "apply", id]);
  const [{ results }] = [JSON.parse(cf("d1", "query", id, "--sql", "SELECT count(*) n FROM cards"))].flat();
  if (results[0].n === 0) {
    cf("d1", "query", id, "--sql", sampleRows().join(";"));
    console.log("Added the sample deck");
  }
}
