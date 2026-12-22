export type { Hit } from "./lexicon.ts";
export { wordsQuery } from "./data.ts";
export { Words } from "./words.tsx";
export { annotator } from "./annotate.ts";
export { progressQuery } from "./learning.ts";
export { LanguagePage } from "./language.tsx";
export const loadDictionary = () => import("./dictionary.tsx");
export { refineLines, splitLines, useCaptionAnnotator } from "./queries.ts";
export { DictionaryLoading } from "./loading.tsx";
