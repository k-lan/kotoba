import { japaneseText, segmenter, type ReadWord, type Token } from "../../contracts.ts";
import { derivable, obvious } from "./derive.ts";
import { hidden, noise, soundCue, normalize, type Word } from "./data.ts";

export function annotator(words: readonly Pick<Word, "word" | "reading" | "status" | "choice">[], common?: ReadonlySet<string>) {
  const known = new Set<string>();
  const unknownTerms = new Set<string>();
  const include = new Set<string>();
  let longest = 0;
  for (const item of words) {
    if (item.choice === "include") include.add(normalize(item.word));
    if (!hidden(item) && ["UNKNOWN", "IGNORED"].includes(item.status.toUpperCase())) {
      const term = normalize(item.word);
      unknownTerms.add(term);
      longest = Math.max(longest, term.length);
      continue;
    }
    for (const value of [item.word, item.reading]) {
      if (!value) continue;
      const term = normalize(value);
      known.add(term);
      longest = Math.max(longest, term.length);
    }
  }

  function phraseKnown(text: string) {
    if (!/^[ぁ-ゖー]+$/.test(text)) return false;
    const parts = Array.from(segmenter.segment(text), part => normalize(part.segment));
    return parts.length > 1 && parts.every(part => known.has(part) && !unknownTerms.has(part));
  }

  const knows = (part: string) => known.has(part) && !unknownTerms.has(part);
  const plain = new Map<string, boolean>();
  function follows(text: string) {
    let result = plain.get(text);
    if (result === undefined) plain.set(text, result = !unknownTerms.has(normalize(text)) && derivable(text, knows));
    return result;
  }

  const settled = new Map<string, boolean>();
  function understood(text: string) {
    let result = settled.get(text);
    if (result === undefined) settled.set(text, result = obvious(text, knows));
    return result;
  }

  return (tokens: readonly Token[]) => {
    const sentence = tokens.map(token => token.text).join("");
    const quiet = new Set<number>();
    for (const pattern of [soundCue, /[ぁ-ゖァ-ヺー]+/gu]) {
      for (const match of sentence.matchAll(pattern)) {
        if (!noise(match[0]) || include.has(normalize(match[0]))) continue;
        for (let j = 0; j < match[0].length; j++) quiet.add(match.index + j);
      }
    }
    const result: ReadWord[] = [];
    let index = 0;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!token) continue;
      const start = index;
      let { text, lemma } = token;
      let unknown = token.word && japaneseText.test(text);
      if (unknown) {
        unknown = !phraseKnown(text);
        let prefix = "";
        for (let j = i; j < tokens.length; j++) {
          const next = tokens[j];
          if (!next?.word || normalize(prefix).length >= longest) break;
          const surface = prefix + next.text;
          const base = prefix + (next.lemma ?? next.text);
          const match = [base, surface].find(value => known.has(normalize(value)) || unknownTerms.has(normalize(value)));
          if (match) {
            text = surface;
            lemma = match === surface ? undefined : match;
            unknown = unknownTerms.has(normalize(match));
            i = j;
          }
          prefix = surface;
        }
      }
      if (unknown && !include.has(normalize(lemma ?? text)) && (quiet.has(start) || noise(text))) unknown = false;
      if (unknown && ![text, lemma ?? text].some(value => unknownTerms.has(normalize(value))) && understood(lemma ?? text)) unknown = false;
      const rare = unknown && common && ![lemma ?? text, text].some(value => common.has(normalize(value)));
      const clear = unknown && (follows(text) || !!lemma && follows(lemma));
      result.push({ text, unknown, ...(lemma && { lemma }), ...(rare && { rare }), ...(clear && { plain: true }) });
      index += text.length;
    }
    return result;
  };
}
