import { z } from "zod";

export interface WordConfig { GEMINI_API_KEY?: string }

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

export async function chooseWords(env: WordConfig, request: Request, send = fetch) {
  const key = env.GEMINI_API_KEY;
  if (!key) return new Response(null, { status: 503 });
  if (Number(request.headers.get("content-length")) > 512 * 1024) return new Response(null, { status: 413 });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const questions = Object.fromEntries(parsed.data.map(({ kind, before, target, after, options }, i) => ["q" + i, {
    type: "choice",
    instructions: "Japanese subtitle:\n" + before + "【" + target + "】" + after + "\n" + prompts[kind],
    criteria: Object.fromEntries([...options.map((option, j) => [ids[j], option]), [other, "None of these"]]),
  }]));
  try {
    const response = await send("https://generativelanguage.googleapis.com/v1beta/decisions", {
      method: "POST", redirect: "error", signal: AbortSignal.any([request.signal, AbortSignal.timeout(20000)]),
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ model: "gemini-decision-2", input: "Answer each question about its own subtitle.", questions }),
    });
    if (!response.ok) return new Response(null, { status: response.status === 429 ? 429 : 502 });
    const { answers } = output.parse(await response.json());
    return Response.json(parsed.data.map(({ options }, i) => {
      const answer = answers["q" + i];
      const choice = answer ? ids.indexOf(answer.choice) : -1;
      return answer && choice >= 0 && choice < options.length && answer.confidence >= 0.8 ? choice : null;
    }), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return new Response(null, { status: 502 });
  }
}
