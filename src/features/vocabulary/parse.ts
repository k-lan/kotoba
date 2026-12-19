type Row = Record<string, unknown>;

function record(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parse(text: string) {
  const value: unknown = JSON.parse(text.replace(/^\uFEFF/, ""));
  const rows: unknown = record(value)
    ? value["WordList"] ?? value["wordList"] ?? value["rows"] ?? value["data"]
    : value;
  if (!Array.isArray(rows) || !rows.length || !rows.every(record))
    throw new Error("Expected a JSON array of word records or a WordList array.");
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return { keys, rows };
}

function field(row: Row, key: string) {
  const value = key && Object.hasOwn(row, key) ? row[key] : "";
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? String(value).trim() : "";
}

export function mapWords(rows: Row[], term: string, reading: string, status: string) {
  const keys = [term, reading, status].filter(Boolean);
  if (!term || new Set(keys).size !== keys.length) throw new Error("Choose distinct columns and a word.");
  return rows.map((raw, index) => {
    const word = field(raw, term);
    if (!word) throw new Error("Missing word on record " + (index + 1) + ". Check the mapping.");
    return { word, reading: field(raw, reading), status: field(raw, status), raw };
  });
}
