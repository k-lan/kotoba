import { youtubeCaptions } from "../features/mining/index.ts";
import { createCard } from "../features/study/index.ts";
import { decode, respond, type Request, type Reply } from "./bridge.ts";

declare const KOTOBA: string;

async function handle(request: Request): Promise<Reply> {
  if (request.kind === "captions") return { cues: await youtubeCaptions(request.id) };
  if (request.kind === "words") {
    const response = await fetch("/api/words", { method: "POST" });
    if (!response.ok) return { error: "Kotobaにログインしてからもう一度お試しください。" };
    const words: { word: string; reading: string; status: string }[] = await response.json();
    return { words: words.map(({ word, reading, status }) => ({ word, reading, status })) };
  }
  const added = await createCard({ ...request.card, audio: decode(request.audio), image: decode(request.image) });
  if (added) window.dispatchEvent(new Event("kotoba-card-created"));
  return { added };
}

chrome.runtime.onMessage.addListener((request: Request | "toggle", sender, reply) => {
  if (location.origin !== KOTOBA || sender.tab || sender.id !== chrome.runtime.id || request === "toggle") return false;
  return respond(handle(request), reply);
});
