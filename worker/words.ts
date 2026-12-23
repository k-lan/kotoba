import { z } from "zod";
import { empty, oversized } from "./reply.ts";

const input = z.array(z.object({
  kind: z.enum(["word", "cut"]),
  before: z.string().max(160), target: z.string().min(1).max(40), after: z.string().max(160),
  options: z.array(z.string().min(1).max(200)).min(2).max(5),
})).min(1).max(300);
const output = z.object({ answers: z.record(z.string(), z.object({ choice: z.string(), confidence: z.number() })) });
const prompts = {
  word: "Which dictionary word is the text in 【】 here?",
  cut: "How is the text in 【】 divided into words here?",
};
const ids = "abcde";
const other = "z";

export async function chooseWords(env: { GEMINI_API_KEY?: string | undefined }, request: Request, send = fetch) {
  const key = env.GEMINI_API_KEY;
  if (!key) return empty(503);
  if (oversized(request, 512 * 1024)) return empty(413);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return empty(400);
  const questions = Object.fromEntries(parsed.data.map(({ kind, before, target, after, options }, i) => ["q" + i, {
    type: "choice",
    instructions: "Japanese subtitle:\n" + before + "【" + target + "】" + after + "\n" + prompts[kind],
    criteria: Object.fromEntries([...options.map((option, j) => [ids[j], option]), [other, "None of these"]]),
  }]));
  try {
    const response = await send("https://generativelanguage.googleapis.com/v1beta/decisions", {
      method: "POST", redirect: "manual", signal: AbortSignal.any([request.signal, AbortSignal.timeout(20000)]),
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ model: "gemini-decision-2", input: "Answer each question about its own subtitle.", questions }),
    });
    if (!response.ok) return empty(response.status === 429 ? 429 : 502);
    const { answers } = output.parse(await response.json());
    return Response.json(parsed.data.map(({ options }, i) => {
      const answer = answers["q" + i];
      const choice = answer ? ids.indexOf(answer.choice) : -1;
      return answer && choice >= 0 && choice < options.length && answer.confidence >= 0.8 ? choice : null;
    }));
  } catch {
    return empty(502);
  }
}
