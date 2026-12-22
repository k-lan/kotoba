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
    const key = await readKey(this.env, "AZURE_KEY");
    const { audio } = await speak(key ? { ...this.env, AZURE_SPEECH_KEY: key } : {}, text);
    return audio;
  }

  async write(word: string, reading: string, avoid: string[] = []) {
    const key = await readKey(this.env, "ANTHROPIC_KEY");
    const model = translationModel(key ? { ...this.env, ANTHROPIC_API_KEY: key } : {});
    if (!model) throw new Error("Claude is not configured");
    return exampleSentence(model, { word, reading, avoid });
  }
}
