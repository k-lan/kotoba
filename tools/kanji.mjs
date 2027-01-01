import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const [source] = process.argv.slice(2);
if (!source) throw new Error("Usage: node tools/kanji.mjs <kanjidic2.xml.gz>");
const better = new Map(readFileSync("tools/kanji-meanings.txt", "utf8").split("\n").filter(Boolean).map(line => [line[0], line.slice(1).trim()]));

const lines = gunzipSync(readFileSync(source)).toString("utf8").split("<character>").slice(1).flatMap(block => {
  const character = /<literal>(.+?)<\/literal>/.exec(block)?.[1];
  const taught = Number(/<grade>(\d+)<\/grade>/.exec(block)?.[1] ?? 99) <= 8;
  if (!character || !taught && !block.includes("<freq>") && !better.has(character)) return [];
  const meanings = [...block.matchAll(/<meaning>([^<]+)<\/meaning>/g)]
    .map(([, text]) => (text ?? "").replace(/ *\([^)]*\)/g, "").replaceAll("&amp;", "&").trim())
    .filter(text => text && !/radical|counter for|kokuji|[;|]/i.test(text));
  const [first, second] = meanings;
  const meaning = better.get(character) ?? (first && second && first.length + second.length <= 16 ? first + ", " + second : first);
  return meaning ? [character + meaning] : [];
});
writeFileSync("src/features/flashcards/kanji.ts", "export const kanjiMeanings = `" + lines.join("\n") + "`;\n");
console.log(lines.length + " kanji");
