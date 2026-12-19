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
  if (!size || result.errors.length || result.data.some((r) => r.length !== size))
    throw new Error("Choose a tab-separated export with consistent fields.");
  const names = Array.from(
    { length: size },
    (_, i) => labels?.[i]?.trim() || "Field " + (i + 1),
  );
  const find = (name: string) =>
    names.findIndex((label) => label.toLowerCase() === name);
  const sentence = find("sentence");
  return {
    rows: result.data,
    names,
    fields: {
      sentence: sentence >= 0 ? sentence : labels ? -1 : 0,
      target: find("target word"),
      definition: find("definitions"),
      image: find("screenshot"),
      audio: find("sentence audio"),
    },
  };
}

export function plain(value: string) {
  return value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/\[sound:[^\]]+\]/gi, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .trim();
}

function japanese(value: string) {
  return plain(value)
    .replace(/\[[^\]\n]*;[^\]\n]*\]/g, "")
    .replace(/([一-龯々])\[[ぁ-ゖァ-ヺー]+\]/g, "$1")
    .replace(/[{}]/g, "")
    .replace(/[ \t　]+/g, "");
}

export function mapNotes(rows: string[][], fields: ReturnType<typeof readNotes>["fields"]) {
  const used = Object.values(fields).filter((i) => i >= 0);
  if (fields.sentence < 0) throw new Error("Select the sentence field.");
  if (new Set(used).size !== used.length)
    throw new Error("Select a different column for each field.");
  const cards = rows.flatMap((row) => {
    const ja = japanese(row[fields.sentence] ?? "");
    if (!ja) return [];
    const media = row[fields.image] ?? "";
    const src = media.match(/<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const image = plain(src?.[1] ?? src?.[2] ?? src?.[3] ?? media);
    const sound = row[fields.audio] ?? row[fields.sentence] ?? "";
    const audio = sound.match(/\[sound:([^\]]+)\]/i)?.[1] ?? "";
    const target = japanese(row[fields.target] ?? "");
    const definition = plain(row[fields.definition] ?? "");
    return [{ ja, target, definition, image, audio }];
  });
  if (!cards.length) throw new Error("No sentences found.");
  return cards;
}
