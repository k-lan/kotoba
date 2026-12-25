import { z } from "zod";
import { accentDrops, moraOf, pitchLevels, pitchShape, type PitchLevel, type PitchRound, type PitchScore, type PitchShape, type PitchWord } from "../src/contracts.ts";
import { checkedRecordings } from "./checked.ts";
import { dayStart } from "./daily.ts";
import { digest, empty } from "./reply.ts";

const input = z.object({ level: z.enum(pitchLevels) });
const length = 20;
const recent = 100;
const shapes: PitchShape[] = ["flat", "first", "middle"];

export type Recording = { word: string; reading: string; accent: string; meaning: string | null; clip: string };
export type Answer = { word: string; reading: string; drop: number; correct: number; level: string; at: number };

const phrase = /.[をがに]\p{Script=Han}|.に(?:なる|する)$|.がない$/u;

const same = ({ word, reading }: { word: string; reading: string }) => word + "\n" + reading;

function shuffle<T>(items: T[], random: () => number) {
  return items.map((item) => ({ item, order: random() })).sort((a, b) => a.order - b.order).map(({ item }) => item);
}

export function heardWords(recordings: Recording[]) {
  const clips = new Map<string, Set<number>>();
  const words = recordings.flatMap(({ word, reading, accent, meaning, clip }) => {
    const mora = moraOf(reading).length;
    const drops = new Set(accentDrops(reading, accent).map((drop) => (drop === mora ? 0 : drop)));
    const heard = clips.get(clip) ?? new Set();
    clips.set(clip, heard);
    for (const drop of drops) heard.add(drop);
    const [drop] = drops;
    return drop === undefined || mora < 2 || phrase.test(word) ? [] : [{ word, reading, meaning: meaning?.split(" · ")[0]?.trim() ?? "", clip, drop }];
  });
  return words.filter(({ clip }) => clips.get(clip)?.size === 1);
}

export const recordingKey = async ({ clip, drop }: Pick<PitchWord, "clip" | "drop">) => (await digest(clip + ":" + drop)).slice(0, 16);

export async function checkedWords(words: PitchWord[], checked: ReadonlySet<string>) {
  const keys = await Promise.all(words.map(recordingKey));
  return words.filter((_, i) => checked.has(keys[i] ?? ""));
}

export function chooseWords(words: PitchWord[], answers: Answer[], level: PitchLevel, count = length, random = Math.random) {
  const last = new Map<string, Answer>();
  for (const answer of answers) if (answer.level === level && (last.get(same(answer))?.at ?? -1) < answer.at) last.set(same(answer), answer);
  const group = ({ drop }: PitchWord) => (level === "drop" && drop ? "first" : pitchShape(drop));
  const lists = shapes.flatMap((shape) => {
    const candidates = shuffle(words.filter((word) => group(word) === shape && (level === "drop" || moraOf(word.reading).length > 2)), random);
    const missed = candidates.filter((word) => last.get(same(word))?.correct === 0);
    const fresh = candidates.filter((word) => !last.has(same(word)));
    const known = candidates.filter((word) => last.get(same(word))?.correct === 1)
      .sort((a, b) => (last.get(same(a))?.at ?? 0) - (last.get(same(b))?.at ?? 0));
    const again = Math.ceil(count / 9);
    const list = [...missed.slice(0, again), ...fresh, ...known, ...missed.slice(again)];
    return list.length ? [list.values()] : [];
  });
  const chosen: PitchWord[] = [];
  const used = new Set<string>();
  const open = new Set(lists);
  while (open.size && chosen.length < count) {
    for (const list of open) {
      let next = list.next();
      while (!next.done && (used.has(same(next.value)) || used.has(next.value.clip))) next = list.next();
      if (next.done) open.delete(list);
      else if (chosen.length < count) {
        used.add(same(next.value)).add(next.value.clip);
        chosen.push(next.value);
      }
    }
  }
  return shuffle(chosen, random);
}

export function scores(answers: Answer[], level: PitchLevel): PitchScore[] {
  const latest = answers.filter((answer) => answer.level === level).sort((a, b) => b.at - a.at).slice(0, recent);
  return shapes.flatMap((shape) => {
    const matching = latest.filter(({ drop }) => pitchShape(drop) === shape);
    return matching.length ? [{ shape, total: matching.length, correct: matching.filter(({ correct }) => correct).length }] : [];
  });
}

export async function pitchRound(db: D1Database, request: Request, checked = checkedRecordings) {
  const parsed = input.safeParse(await request.json());
  if (!parsed.success) return empty(400);
  const { level } = parsed.data;
  const skipped = "SELECT payload->>'$.clip' FROM observations WHERE kind='pitchSkip'";
  const [recordings, answers] = await Promise.all([
    db.prepare(`WITH recordings AS (
        SELECT DISTINCT coalesce(nullif(t.value->>5,''),t.value->>0) word,t.value->>1 reading,t.value->>2 accent,
          t.value->>3 meaning,t.value->>4 clip
        FROM lookup_details d,json_each(d.detail) p,json_each(CASE p.type WHEN 'array' THEN p.value ELSE '[]' END) t
        WHERE CASE t.type WHEN 'array' THEN t.value->>4<>'' AND t.value->>2<>'' ELSE 0 END
      )
      SELECT word,reading,accent,meaning,clip FROM recordings
      WHERE clip IN (SELECT name FROM media) AND clip NOT IN (${skipped})`).all<Recording>(),
    db.prepare(`SELECT payload->>'$.word' word,payload->>'$.reading' reading,payload->>'$.drop' "drop",
        payload->>'$.correct' correct,payload->>'$.level' level,at_ms at
      FROM observations WHERE kind='pitch' AND payload->>'$.clip' NOT IN (${skipped})`).all<Answer>(),
  ]);
  const start = dayStart(Date.now());
  const round: PitchRound = {
    words: chooseWords(await checkedWords(heardWords(recordings.results), checked), answers.results, level),
    today: answers.results.filter(({ at }) => at >= start).length,
    scores: scores(answers.results, level),
  };
  return Response.json(round);
}
