import { WorkerEntrypoint } from "cloudflare:workers";
import worker, { type Env } from "./index.ts";
import { refill } from "./generated.ts";
import { readKey } from "./keys.ts";
import { speak } from "./speak.ts";
import { exampleSentence, translationModel } from "./translate.ts";

export default {
  ...worker,
  scheduled(_, env, context) {
    context.waitUntil(refill(env));
  },
} satisfies ExportedHandler<Env>;

export class Samples extends WorkerEntrypoint<Env> {
  async speak(text: string) {
    return (await speak({ ...this.env, AZURE_SPEECH_KEY: await readKey(this.env, "AZURE_KEY") }, text)).audio;
  }

  async write(word: string, reading: string, avoid: string[] = []) {
    const model = translationModel({ ...this.env, ANTHROPIC_API_KEY: await readKey(this.env, "ANTHROPIC_KEY") });
    if (!model) throw new Error("Claude is not configured");
    return exampleSentence(model, { word, reading, avoid });
  }
}
