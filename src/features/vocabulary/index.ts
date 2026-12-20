export type { Hit } from "./lexicon.ts";
export { variantsQuery, wordsQuery, indexWords, type Word } from "./data.ts";
export { Words } from "./words.tsx";
export { annotator } from "./annotate.ts";
export { progressQuery } from "./learning.ts";
export { LanguageTabs } from "./language.tsx";
export const loadDictionary = () => import("./dictionary.tsx");
export { captionWords, variantKeys } from "./coverage.ts";
