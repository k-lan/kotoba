import { mountImport } from "./features/anki/index.ts";
import { mountReview } from "./features/flashcards/index.ts";

function get<T extends HTMLElement>(selector: string, type: new () => T): T {
  const node = document.querySelector(selector);
  if (!(node instanceof type)) throw new Error(selector);
  return node;
}

const review = mountReview(get);
mountImport(get, review.load, review.setMedia);
