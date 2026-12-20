import { hidden, noise, soundCue, normalize, type Word } from "./data.ts";

export function annotator(words: readonly Pick<Word, "word" | "reading" | "status" | "choice">[], stems: Record<string, string> = {}) {
  const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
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

  return (sentence: string) => {
    const tokens = Array.from(segmenter.segment(sentence));
    const quiet = new Set<number>();
    for (const pattern of [soundCue, /[ぁ-ゖァ-ヺー]+/gu]) {
      for (const match of sentence.matchAll(pattern)) {
        if (!noise(match[0]) || include.has(normalize(match[0]))) continue;
        for (let j = 0; j < match[0].length; j++) quiet.add(match.index + j);
      }
    }
    const result: { text: string; unknown: boolean; lemma?: string }[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!token) continue;
      let text = token.segment;
      let lemma: string | undefined;
      let unknown = !!token.isWordLike && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
      if (unknown) {
        const polite = /^([一-龯々ぁ-ゖァ-ヺー]{1,18}?)(?:ませんでした|ましょう|ました|ません|ます)/u.exec(sentence.slice(token.index, token.index + 26));
        const verb = polite?.[1] && stems[polite[1]];
        let candidate = "";
        for (let j = i; j < tokens.length; j++) {
          const next = tokens[j];
          if (!next?.isWordLike) break;
          candidate += next.segment;
          const term = normalize(candidate);
          if (verb && candidate === polite?.[0]) {
            text = candidate;
            lemma = verb;
            unknown = !known.has(normalize(verb)) || unknownTerms.has(normalize(verb));
            i = j;
          }
          if (term.length > Math.max(longest, verb ? polite[0].length : 0)) break;
          if (known.has(term) || unknownTerms.has(term)) {
            text = candidate;
            lemma = undefined;
            unknown = unknownTerms.has(term);
            i = j;
          }
        }
      }
      if (unknown && !include.has(normalize(text)) && (quiet.has(token.index) || noise(text))) unknown = false;
      result.push(lemma ? { text, unknown, lemma } : { text, unknown });
    }
    return result;
  };
}
