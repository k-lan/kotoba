import { normalize, type Word } from "./data.ts";

export function annotator(words: readonly Pick<Word, "word" | "reading" | "status">[]) {
  const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
  const known = new Set<string>();
  let longest = 0;
  for (const item of words) {
    if (item.status.toUpperCase() === "UNKNOWN") continue;
    for (const value of [item.word, item.reading]) {
      if (!value) continue;
      const term = normalize(value);
      known.add(term);
      longest = Math.max(longest, term.length);
    }
  }

  return (sentence: string) => {
    const tokens = Array.from(segmenter.segment(sentence));
    const result: { text: string; unknown: boolean }[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!token) continue;
      let text = token.segment;
      let unknown = !!token.isWordLike && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
      if (unknown) {
        let candidate = "";
        for (let j = i; j < tokens.length; j++) {
          const next = tokens[j];
          if (!next?.isWordLike) break;
          candidate += next.segment;
          const term = normalize(candidate);
          if (term.length > longest) break;
          if (known.has(term)) {
            text = candidate;
            unknown = false;
            i = j;
          }
        }
      }
      result.push({ text, unknown });
    }
    return result;
  };
}
