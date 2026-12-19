import { computeParameters, FSRSBindingItem as FSRSItem, FSRSBindingReview as FSRSReview, FSRSBinding as FSRS } from "@open-spaced-repetition/binding";
import { writeFileSync, mkdirSync } from "node:fs";
import { inspect } from "./inspect.mjs";
import { sourcePath } from "./sources.mjs";
import { scheduler } from "../src/features/study/queue.ts";

const day = ms => Math.floor((ms + 5 * 3600000) / 86400000);
const path = process.argv[2] ?? sourcePath("anki");
const { events } = await inspect(path, db => ({
  events: db.prepare("SELECT id,cid,ease FROM revlog WHERE ease BETWEEN 1 AND 4 AND type IN (0,1,2) ORDER BY id").all(),
}));
const cutoff = day(events[Math.floor(events.length * 0.8)].id);
const histories = new Map();
const training = [], validation = [];
for (const { id, cid, ease } of events) {
  const history = histories.get(cid) ?? { day: day(id), ratings: [] };
  const gap = day(id) - history.day;
  history.ratings.push(new FSRSReview(ease, gap));
  history.day = day(id);
  histories.set(cid, history);
  if (gap > 0) {
    const split = day(id) < cutoff ? training : validation;
    split.push(new FSRSItem(history.ratings));
  }
}
const options = { modelVersion: "FSRS-6", enableShortTerm: true, numRelearningSteps: 1 };
const evaluate = weights => new FSRS(weights).evaluate(validation);
console.log(training.length, validation.length);
const defaults = evaluate(scheduler.parameters.w);
const weights = await computeParameters(training, options);
const fitted = evaluate(weights);
const improved = fitted.logLoss < defaults.logLoss && fitted.rmseBins < defaults.rmseBins;
const report = { cutoff: new Date(cutoff * 86400000).toISOString().slice(0,10),
  train: training.length, validation: validation.length, defaults, fitted, improved };
console.log(report);
mkdirSync("private", { recursive: true });
writeFileSync("private/fit.json", JSON.stringify({ ...report, weights }, null, 2));
const selected = improved ? await computeParameters([...training, ...validation], options) : scheduler.parameters.w;
writeFileSync("private/weights.json", JSON.stringify(selected));
