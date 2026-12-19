export type Cue = { start: number; end: number; text: string };
export type Clip = { start: number; end: number; frame: number };
export type Media = { image: File; audio: File };

type Origin = { source: string; startMs: number; endMs: number; frameMs: number };
export function youtubeOrigin(id: string, { start, end, frame }: Clip): Origin {
  return {
    source: "youtube:" + id,
    startMs: Math.round(start * 1000), endMs: Math.round(end * 1000), frameMs: Math.round(frame * 1000),
  };
}

type Capture = Media & { origin?: Origin };

export type Source = {
  duration: number;
  capture: (clip: Clip, signal: AbortSignal) => Promise<Capture>;
};

type Fields = { ja: string; target: string; definition: string };
export type Save = (draft: Fields & Partial<Capture>) => Promise<{ added: boolean; receipt?: string }>;
export type UndoCreation = (receipt: string) => Promise<boolean>;
export type Annotate = (text: string) => { text: string; unknown: boolean }[];
export type Selection = { source: Source; cue: Cue; following: Cue[]; time: number; target: string };

export function validate(clip: Clip, duration: number) {
  const { start, end, frame } = clip;
  if (!(start >= 0 && end > start && end <= duration && end - start <= 60))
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

export function pausedCue(lines: Cue[], time: number) {
  return lines.findLastIndex(line => Math.abs(line.end - time) < boundaryTolerance);
}

export function timing(cue: Cue, duration: number, time: number): Clip {
  const start = Math.max(0, cue.start);
  const end = Math.min(duration, cue.end);
  const inside = time > start + boundaryTolerance && time < end - boundaryTolerance;
  const frame = inside ? time : (start + end) / 2;
  return { start, end, frame };
}

export function clock(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return minutes + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}
