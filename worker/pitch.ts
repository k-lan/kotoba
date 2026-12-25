import { pitchShape, type PitchHistory, type PitchScore, type PitchShape } from "../src/contracts.ts";
import { dayStart } from "./daily.ts";
import { empty } from "./reply.ts";

const recent = 100;
const shapes: PitchShape[] = ["flat", "first", "middle"];
const clipPath = /^pairs\/(?:tofugu|kanjialive)\/[a-z]+-\d\.mp3$/;

export type Answer = { clip: string; drop: number; correct: number; at: number };

export function scores(answers: Answer[]): PitchScore[] {
  const latest = answers.toSorted((a, b) => b.at - a.at).slice(0, recent);
  return shapes.flatMap((shape) => {
    const matching = latest.filter(({ drop }) => pitchShape(drop) === shape);
    return matching.length ? [{ shape, total: matching.length, correct: matching.filter(({ correct }) => correct).length }] : [];
  });
}

export async function pitchHistory(db: D1Database) {
  const skips = "FROM observations WHERE kind='pitchSkip' AND payload->>'$.level'='pair'";
  const [skipped, answers] = await Promise.all([
    db.prepare(`SELECT DISTINCT payload->>'$.clip' clip ${skips}`).all<{ clip: string }>(),
    db.prepare(`SELECT payload->>'$.clip' clip,payload->>'$.drop' "drop",payload->>'$.correct' correct,at_ms at
      FROM observations WHERE kind='pitch' AND payload->>'$.level'='pair' AND payload->>'$.clip' NOT IN (SELECT payload->>'$.clip' ${skips})
      ORDER BY at_ms`).all<Answer>(),
  ]);
  const start = dayStart(Date.now());
  const history: PitchHistory = {
    today: answers.results.filter(({ at }) => at >= start).length,
    scores: scores(answers.results),
    last: [...new Map(answers.results.map(({ clip, correct, at }) => [clip, { clip, correct, at }])).values()],
    skipped: skipped.results.map(({ clip }) => clip),
  };
  return Response.json(history);
}

export async function pairClip(assets: { fetch: (url: string) => Promise<Response> } | undefined, name: string, base: string) {
  if (!assets || !clipPath.test(name)) return empty(404);
  const file = await assets.fetch(new URL("/" + name, base).href);
  return file.ok ? new Response(file.body, { headers: { "Content-Type": "audio/mpeg" } }) : empty(404);
}
