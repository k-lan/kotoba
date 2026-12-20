import { api } from "../contracts.ts";
import { youtubeCaptions, lookupWord } from "../features/mining/index.ts";
import { createCard, undoCreation } from "../features/study/index.ts";
import { attachments, respond, type Request, type Reply } from "./bridge.ts";

declare const KOTOBA: string;

async function handle(request: Request): Promise<Reply> {
  if (request.kind === "lookup") return { entry: await lookupWord(request.text, "youtube") };
  if (request.kind === "captions") return { cues: await youtubeCaptions(request.id) };
  if (request.kind === "words") {
    const response = await fetch(api.words, { method: "POST" });
    if (!response.ok) return { error: "学習ページにログインしてからもう一度お試しください。" };
    const words: { word: string; reading: string; status: string }[] = await response.json();
    return { words: words.map(({ word, reading, status }) => ({ word, reading, status })) };
  }
  if (request.kind === "undoCreation") {
    const removed = await undoCreation(request.receipt, request.source);
    if (removed) window.dispatchEvent(new Event("kotoba-card-created"));
    return { removed };
  }
  const result = await createCard(attachments(request));
  if (result.added) window.dispatchEvent(new Event("kotoba-card-created"));
  return result;
}

chrome.runtime.onMessage.addListener((request: Request | "toggle", sender, reply) => {
  if (location.origin !== KOTOBA || sender.tab || sender.id !== chrome.runtime.id || request === "toggle") return false;
  return respond(handle(request), reply);
});
