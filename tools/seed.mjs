import { readFileSync } from "node:fs";
import { client } from "./stage.mjs";
import * as sql from "./project.mjs";

const { cards, weights } = JSON.parse(readFileSync("private/collection.json", "utf8"));
const { weights: trainingWeights, ...report } = JSON.parse(readFileSync("private/fit.json", "utf8"));
const deck = "b6b3f5a1129e2ae70ddbcf084d815ce2a67073074c94ab3e8ec60f911f9a5eb4";
const vocab = "2aef56fdbe0ce989013048dee0c8f789a44fac50cdad0dbe9e9a7db0e21bb7dc";
if (!process.argv.includes("--apply")) throw new Error("Use --apply to seed kotoba-dev after staging");
const query = await client()();
const [ready] = await query("SELECT count(*) n FROM source_manifests WHERE snapshot IN (?,?)", [deck,vocab]);
if (ready.n !== 2) throw new Error("Both December source manifests are required");
await query(sql.words, [vocab]);
await query(sql.model, [deck, JSON.stringify(weights), JSON.stringify(report)]);
for (let i = 0; i < cards.length; i += 400) {
  const payload = JSON.stringify(cards.slice(i, i + 400).map(card => ({
    ...card, dueMs: Date.parse(card.schedule.due),
  })));
  await query(sql.cards, [payload]);
  await query(sql.schedules, [payload]);
}
await query(sql.reviews, [deck]);
console.log(await query("SELECT (SELECT count(*) FROM cards) cards,(SELECT count(*) FROM reviews) reviews,(SELECT sum(suspended) FROM schedules) suspended,(SELECT count(*) FROM vocabulary) words", []));
