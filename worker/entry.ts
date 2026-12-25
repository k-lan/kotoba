import { WorkerEntrypoint } from "cloudflare:workers";
import worker, { type Env } from "./index.ts";
import { refill } from "./generated.ts";
import { gather } from "./suggestions.ts";
import { readKey } from "./keys.ts";
import { speak, type Part } from "./speak.ts";
import { exampleSentence, translationModel } from "./translate.ts";

export default {
  ...worker,
  scheduled(_, env, context) {
    context.waitUntil(refill(env));
    context.waitUntil(gather(env));
  },
} satisfies ExportedHandler<Env>;

export class Samples extends WorkerEntrypoint<Env> {
  async speak(text: string, speaker: Part["speaker"] = "woman", delivery = "warm and natural") {
    return (await speak(await readKey(this.env, "GEMINI_KEY"), { text, speaker, delivery })).audio;
  }

  async write(word: string, reading: string, avoid: string[] = []) {
    const model = translationModel({ ...this.env, ANTHROPIC_API_KEY: await readKey(this.env, "ANTHROPIC_KEY") });
    if (!model) throw new Error("Claude is not configured");
    return exampleSentence(model, { word, reading, avoid });
  }
}
