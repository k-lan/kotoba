import Papa from "papaparse";

export function readNotes(text: string) {
  const source = text.replace(/^\uFEFF/, "");
  const headers = source.match(/^(?:#[^\r\n]*\r?\n)*/)?.[0] ?? "";
  const labels = headers.match(/^#columns:(.*)$/im)?.[1]?.split("\t");
  const result = Papa.parse<string[]>(source.slice(headers.length), {
    delimiter: "\t",
    skipEmptyLines: "greedy",
  });
  const size = result.data[0]?.length ?? 0;
  if (
    result.errors.length ||
    size < 2 ||
    result.data.some((r) => r.length !== size)
  ) {
    throw new Error(
      "Choose a tab-separated Anki notes export with at least two consistent fields.",
    );
  }
  const rows = result.data.map((row) =>
    row.map((value) =>
      value
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/<[^>]*>/g, "")
        .trim(),
    ),
  );
  return {
    rows,
    names: Array.from(
      { length: size },
      (_, i) => labels?.[i] || "Field " + (i + 1),
    ),
  };
}

export function mapNotes(rows: string[][], sentence: number, meaning: number) {
  if (sentence === meaning) throw new Error("Select two different fields.");
  const cards = rows.flatMap((row) => {
    const clean = (i: number) =>
      row[i]?.replace(/\[sound:[^\]]+\]/g, "").trim();
    const ja = clean(sentence);
    const en = clean(meaning);
    const audio = row.join(" ").match(/\[sound:([^\]]+)\]/)?.[1] ?? "";
    return ja && en ? [{ ja, en, audio }] : [];
  });
  if (!cards.length)
    throw new Error("No complete sentence and meaning pairs found.");
  return cards;
}
