import { readFileSync } from "node:fs";
import { readRow, allWords, foldKana } from "@johnmorrisdotca/jisho/words";

export async function headwords() {
  const base = new URL("./data/words/", import.meta.resolve("@johnmorrisdotca/jisho/words"));
  const { MANIFEST } = await import(new URL("manifest.data.js", base).href);
  const { EXTRA_MANIFEST } = await import(new URL("extra-manifest.data.js", base).href);
  const rows = new Map();
  for (const manifest of [MANIFEST, EXTRA_MANIFEST]) {
    for (const load of manifest.readings.load) {
      for (const line of (await load()).rows) {
        const { id, reading } = readRow(line);
        rows.set(id + "/" + reading, line);
      }
    }
  }
  if (rows.size !== EXTRA_MANIFEST.rowCount) throw new Error("Incomplete JMdict reading index");
  const files = new Map(Array.from({length: 256}, (_, page) => [page, []]));
  const initials = new Set();
  for (const line of rows.values()) {
    const row = readRow(line);
    const [word] = allWords({ entries: new Map([[row.reading, [row]]]) });
    const brief = [
      word.id,
      word.written,
      word.reading,
      word.forms,
      word.kinds,
      word.common,
      word.meaning,
      word.rank,
    ];
    initials.add(foldKana(row.reading.normalize("NFKC"))[0]);
    const pages = new Set(
      [row.reading, ...row.forms].map((s) => foldKana(s.normalize("NFKC")).charCodeAt(0) % 256),
    );
    for (const page of pages) {
      files.get(page).push(brief);
    }
  }
  const credits = "JMdict © EDRDG · CC BY-SA 4.0 · Regrouped by initial character from @johnmorrisdotca/jisho";
  const data = new Map(
    [...files].map(([n, entries]) => [
      n,
      JSON.stringify({
        credits,
        entries: entries.sort((a, b) => a[7] - b[7]),
      }),
    ]),
  );
  data.set("initials", JSON.stringify([...initials].sort()));
  return data;
}

export function notices() {
  const base = "node_modules/@johnmorrisdotca/jisho/";
  return ["LICENSE", "NOTICE.md"].map((f) => readFileSync(base + f, "utf8")).join("\n");
}
