import type { Token, WordMark } from "../contracts.ts";
import type { Save, Cue, Entry, ReportTime } from "../features/mining/index.ts";

type Draft = Parameters<Save>[0];
type Attachment = { type: string; data: string };
type Word = { word: string; reading: string; status: string; choice?: "exclude" | "include" };
export type SubtitleAction = "load" | "regroup" | "refresh" | "cancel" | "status" | "price";
export type Request = { kind: "subtitles"; id: string; action: SubtitleAction; duration: number } | { kind: "split" | "refine"; texts: string[]; names: readonly string[] } | { kind: "mark"; id: string; mark: WordMark } | { kind: "lookup" | "dictionary"; text: string } | { kind: "undoCreation"; receipt: string; source: string } | { kind: "captions"; id: string; url?: string } | { kind: "time"; id: string; activity: Parameters<ReportTime>[0]; ms: number } | { kind: "words" } | { kind: "common" } | {
  kind: "save";
  card: Omit<Draft, "audio" | "image">;
  audio?: Attachment | undefined;
  image?: Attachment | undefined;
};
export type Reply = { stage: string } | { load: string; refresh: string; regroup: string } | { lines: Token[][] } | { marked: true } | { timed: true } | { opened: true } | {entry: Entry | null} | { cues: Cue[]; localGrouping?: boolean } | { words: Word[] } | { common: string[] } | Awaited<ReturnType<Save>> | { removed: boolean } | { error: string };

export async function encode(file: File): Promise<Attachment> {
  const reader = new FileReader();
  return new Promise((resolve, reject) => {
    reader.onload = () => {
      const result = String(reader.result);
      resolve({ type: file.type, data: result.slice(result.indexOf(",") + 1) });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function decode({ type, data }: Attachment) {
  return new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], "sentence", { type });
}

export function attachments({ card, audio, image }: Extract<Request, { kind: "save" }>) {
  return { ...card, ...(audio && { audio: decode(audio) }), ...(image && { image: decode(image) }) };
}
