import type { Furigana } from "../../contracts.ts";

const annotation = /\[(?:[^\]\n]*;[^\]\n]*|[ぁ-ゖァ-ヺー]+(?:,[ぁ-ゖァ-ヺー]+)?)\]/gu;

export function cleanText(text: string) {
  return text
    .replace(annotation, "")
    .replace(/[{}]/g, "")
    .replace(/(?<=[ぁ-んァ-ヶ一-龯]) +(?=[ぁ-んァ-ヶ一-龯])/g, "")
    .replace(/ *\n[ \t\n]*/g, "\n")
    .trim();
}

function definitionLines(text: string) {
  const lines = text
    .replace(/[{}]/g, "")
    .replace(/\r\n?|\u2028|\u2029|<br\s*\/?>/gi, "\n")
    .trim();
  if (!lines.includes("★")) return lines;
  return lines
    .replace(/(?<=[a-zA-Z.)])[ \t]*(?=[一-龯々ぁ-ゖァ-ヺー]+[ \t]*(?:[（(][ぁ-ゖァ-ヺー]+[）)][ \t]*)?★)/gu, "\n")
    .replace(/(\S)[ \t]*([・·])(?=[ \t]*[a-zA-Z])/g, "$1\n$2");
}

export function editableDefinition(text: string) {
  return definitionLines(text).replace(annotation, "");
}

export function definitionParts(text: string) {
  const parts: Furigana[] = [];
  const normalized = definitionLines(text);
  let start = 0;
  for (const match of normalized.matchAll(/([一-龯々]+)\[([ぁ-ゖァ-ヺー]+)(?:[,;][^\]\n]*)?\]/gu)) {
    parts.push({ text: normalized.slice(start, match.index).replace(annotation, "") });
    parts.push({ text: match[1] ?? "", reading: match[2] ?? "" });
    start = match.index + match[0].length;
  }
  parts.push({ text: normalized.slice(start).replace(annotation, "") });
  return parts;
}

export function alignWords(text: string, tokens: (string | string[])[] = []) {
  const result: (string | string[])[] = [];
  let offset = 0;
  for (const token of tokens) {
    if (typeof token === "string" || !token[0]) continue;
    const at = text.indexOf(token[0], offset);
    if (at < 0) continue;
    if (at > offset) result.push(text.slice(offset, at));
    result.push(token);
    offset = at + token[0].length;
  }
  if (offset < text.length) result.push(text.slice(offset));
  return result;
}
