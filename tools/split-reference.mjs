import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { loadExamples } from "@johnmorrisdotca/jisho/examples";
import { allWords, loadCommonWords } from "@johnmorrisdotca/jisho/words";

const options = { mode: "unfiltered" };
const words = allWords(await loadCommonWords(options));
const rows = new Map();
for (let i = 7; i < words.length && rows.size < 400; i += Math.floor(words.length / 640)) {
  const [example] = await loadExamples(words[i].id, options);
  if (example) rows.set(example.japanese, words[i].id);
}
const input = Array.from(rows, ([sentence, id]) => JSON.stringify({ id, sentence })).join("\n");
const output = execFileSync("python", ["tools/analyze.py"], { input, encoding: "utf8", maxBuffer: 64 * 1024 ** 2 });
const result = [];
for (const [i, line] of output.trim().split("\n").entries()) {
  const sentence = [...rows.keys()][i];
  const { id, tokens } = JSON.parse(line);
  if (tokens.map(token => token[0]).join("") !== sentence) continue;
  const ends = [];
  const verbs = [];
  let offset = 0;
  for (const [surface, , lemma, pos] of tokens) {
    if (["動詞", "形容詞"].includes(pos) && /^\p{Script=Han}/u.test(lemma)) verbs.push([offset, lemma]);
    offset += surface.length;
    ends.push(offset);
  }
  result.push(JSON.stringify([id, ends, verbs]));
}
writeFileSync("tests/split-reference.json", "[\n" + result.join(",\n") + "\n]\n");
console.log(result.length, "sentences");
