import { allWords, loadCommonWords } from "@johnmorrisdotca/jisho/words";
import { normalize } from "./data.ts";

export async function commonTerms() {
  const terms = new Set<string>();
  for (const { written, reading, forms } of allWords(await loadCommonWords({ mode: "unfiltered" })))
    for (const term of [written, reading, ...forms]) terms.add(normalize(term));
  return [...terms];
}
