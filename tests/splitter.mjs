import { createSplitter } from "../src/features/vocabulary/split.ts";
import { shards } from "../tools/dictionary.mjs";

export function splitter() {
  let lines;
  return async text => {
    lines ??= createSplitter(JSON.parse(shards().verbs).stems);
    return (await lines([text]))[0];
  };
}
