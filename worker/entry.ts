import { WorkerEntrypoint } from "cloudflare:workers";
import worker, { type Env } from "./index.ts";
import { readKey } from "./keys.ts";
import { speak } from "./speak.ts";
import { exampleSentence, translationModel } from "./translate.ts";

export default worker;

export class Samples extends WorkerEntrypoint<Env> {
  async speak(text: string, voice: string) {
    const key = await readKey(this.env, "AZURE_KEY");
    return speak(key ? { ...this.env, AZURE_SPEECH_KEY: key } : {}, text, voice);
  }

  async write(word: string, reading: string, avoid: string[] = []) {
    const key = await readKey(this.env, "ANTHROPIC_KEY");
    const model = translationModel(key ? { ...this.env, ANTHROPIC_API_KEY: key } : {});
    if (!model) throw new Error("Claude is not configured");
    return exampleSentence(model, { word, reading, avoid });
  }
}
