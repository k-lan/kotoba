import { maxClipMs, type CardDraft, type CardMedia, type CardOrigin, type SaveResult, type Token } from "../../contracts.ts";
export type Cue = { start: number; end: number; text: string };
export type Clip = { start: number; end: number; frame: number };
export type { CardMedia as Media } from "../../contracts.ts";

export function youtubeOrigin(id: string, clip: Clip) {
  return clipOrigin("youtube:" + id, clip);
}

export function clipOrigin(source: string, { start, end, frame }: Clip): CardOrigin {
  return {
    source,
    startMs: Math.round(start * 1000), endMs: Math.round(end * 1000), frameMs: Math.round(frame * 1000),
  };
}

type Capture = CardMedia & { origin?: CardOrigin };

export type Source = {
  duration: number;
  capture: (clip: Clip, signal: AbortSignal) => Promise<Capture>;
};

export type Save = (draft: CardDraft) => Promise<SaveResult>;
export type UndoCreation = (receipt: string, source?: string) => Promise<boolean>;
export type Annotate = (tokens: readonly Token[]) => { text: string; unknown: boolean; lemma?: string; rare?: true }[];
export type Selection = { source: Source; cue: Cue; following: Cue[]; time: number; target: string; unknown?: string[] };

export function unknownWords(lines: readonly ReturnType<Annotate>[]) {
  return [...new Set(lines.flat().filter(part => part.unknown).map(part => part.lemma ?? part.text))];
}

export function targetChoices({ cue, target, unknown = [] }: Pick<Selection, "cue" | "target" | "unknown">) {
  const whole = target.trim() === cue.text.trim();
  if (target && (!whole || !unknown.length)) return [target];
  return unknown;
}

export function validate(clip: Clip, duration: number) {
  const { start, end, frame } = clip;
  if (!(start >= 0 && end > start && end <= duration && end - start <= maxClipMs / 1000))
    throw new Error("動画内の60秒以内の範囲を選んでください。");
  if (!(start <= frame && frame < end))
    throw new Error("範囲内のフレームを選んでください。");
}

const boundaryTolerance = 0.12;

export function locate(lines: Cue[], time: number) {
  const current = lines.findLastIndex(line => line.start <= time && time < line.end);
  const previous = current < 0 ? lines.findLastIndex(line => line.start <= time) : current - 1;
  return { current, previous, next: current < 0 ? previous + 1 : current + 1 };
}

export function recentClip(time: number, duration: number): Cue {
  const end = Math.min(duration, time < boundaryTolerance ? 5 : time);
  return { start: Math.max(0, end - 5), end, text: "" };
}

export type Group = { anchor: number; from: number; to: number };
export const groupLimit = 5;

export function markLine(group: Group | undefined, index: number): { group: Group | undefined; capped: boolean } {
  if (index < 0) return { group, capped: false };
  if (!group) return { group: { anchor: index, from: index, to: index }, capped: false };
  if (index === group.from || index === group.to) {
    if (group.from === group.to) return { group: undefined, capped: false };
    const from = index === group.from ? group.from + 1 : group.from;
    const to = index === group.from ? group.to : group.to - 1;
    return { group: { anchor: Math.min(to, Math.max(from, group.anchor)), from, to }, capped: false };
  }
  const inside = index > group.from && index < group.to;
  const from = inside ? Math.min(group.anchor, index) : Math.min(group.from, index);
  const to = inside ? Math.max(group.anchor, index) : Math.max(group.to, index);
  if (to - from + 1 > groupLimit) return { group, capped: true };
  return { group: { anchor: group.anchor, from, to }, capped: false };
}

export function groupCue(lines: Cue[], group: Group): Cue | undefined {
  const members = lines.slice(group.from, group.to + 1);
  const first = members[0];
  const last = members.at(-1);
  if (!first || !last) return;
  return { start: first.start, end: Math.max(first.end, last.end), text: members.map(line => line.text.trim()).join("\n") };
}

export function timing(cue: Cue, duration: number, time: number): Clip {
  const start = Math.max(0, cue.start);
  const end = Math.min(duration, cue.end);
  const inside = time > start + boundaryTolerance && time < end - boundaryTolerance;
  const frame = inside ? time : (start + end) / 2;
  return { start, end, frame };
}
