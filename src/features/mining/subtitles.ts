import type { Cue } from "./model.ts";

function seconds(value: string) {
  const parts = value.replace(",", ".").split(":");
  if (!/^(?:\d+:)?[0-5]?\d:[0-5]\d(?:[.,]\d{1,3})?$/.test(value)) return NaN;
  return parts.reduce((sum, part) => 60 * sum + Number(part), 0);
}

export function parseSubtitles(source: string): Cue[] {
  const cues: Cue[] = [];
  function add(from: string, to: string, body: string) {
    const start = seconds(from);
    const end = seconds(to);
    const text = body.replace(/\{\\[^}]*\}/g, "").replace(/<[^>]*>/g, "")
      .replace(/\\[nN]/g, "\n").replace(/\\h/g, " ")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&(?:lrm|rlm);/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim();
    if (Number.isFinite(end) && end > start && text) cues.push({ start, end, text });
  }
  const lines = source.replace(/^\uFEFF/, "").split(/\r\n?|\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]?.trim() ?? "";
    if (line.startsWith("Dialogue:")) {
      const fields = line.split(",");
      add(fields[1]?.trim() ?? "", fields[2]?.trim() ?? "", fields.slice(9).join(","));
      continue;
    }
    const times = /^(\S+)\s+-->\s+(\S+)/.exec(line);
    if (!times) continue;
    const body = [];
    while (lines[i + 1]?.trim()) body.push(lines[++i]);
    add(times[1] ?? "", times[2] ?? "", body.join("\n"));
  }
  if (!cues.length) throw new Error("字幕が見つかりません。SRT、VTT、ASSをお試しください。");
  return cues.sort((a, b) => a.start - b.start);
}

export async function readSubtitles(file: File) {
  if (file.size > 16 * 1024 ** 2) throw new Error("16MiB以下の字幕ファイルを選択してください。");
  const bytes = await file.arrayBuffer();
  const utf8 = new TextDecoder().decode(bytes);
  return parseSubtitles(utf8.includes("\uFFFD") ? new TextDecoder("shift_jis").decode(bytes) : utf8);
}

export function synchronize(cues: Cue[], offset: number, duration: number): Cue[] {
  return cues.map(({ start, end, text }) => ({
    start: Math.max(0, start + offset), end: Math.min(duration, end + offset), text,
  })).filter(cue => cue.end > cue.start);
}
