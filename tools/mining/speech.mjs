import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const execute = promisify(execFile);
const maxDuration = 7140;

function align(phrase) {
  const words = phrase.words;
  if (!words?.length) throw new Error("Missing word timestamps");
  const texts = words.map(w => w.text);
  if (typeof phrase.text !== "string" || texts.join("") === phrase.text) return texts;
  const strip = s => s.replace(/[\p{P}\s]/gu, "").toLowerCase();
  if (strip(phrase.text) !== strip(texts.join("")) || texts.some(t => !strip(t))) return texts;
  const result = [];
  let pos = 0;
  for (const text of texts) {
    const start = pos;
    let count = strip(text).length;
    while (pos < phrase.text.length && count > 0) count -= strip(phrase.text[pos++]).length;
    while (pos < phrase.text.length && /[、。！？!?，,.…」』）\s]/u.test(phrase.text[pos])) pos++;
    result.push(phrase.text.slice(start, pos));
  }
  return pos === phrase.text.length ? result : texts;
}

export function azureWords(result) {
  const words = [];
  for (const phrase of result.phrases) {
    if (!phrase.text?.trim() && !phrase.words?.length) continue;
    const texts = align(phrase);
    for (const [i, w] of phrase.words.entries()) {
      const start = w.offsetMilliseconds / 1000;
      const end = start + w.durationMilliseconds / 1000;
      const text = texts[i];
      if (!w.durationMilliseconds && words.length && /^[\p{P}\s]+$/u.test(text)) words.at(-1).text += text;
      else words.push({ text, start, end, speaker: phrase.speaker });
    }
  }
  return words.sort((a, b) => a.start - b.start);
}

export async function prepareAudio(path, dir, duration, signal) {
  const { stdout } = await execute("ffprobe", [
    "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path,
  ], { signal, timeout: 30000 });
  const seconds = Number(stdout);
  if (!(seconds > 0 && seconds <= maxDuration && Math.abs(seconds - duration) <= 1.5))
    throw new Error("Audio duration mismatch");
  const out = join(dir, "speech.ogg");
  await execute("ffmpeg", [
    "-nostdin", "-v", "error", "-i", path, "-map", "0:a:0", "-map_metadata", "-1",
    "-ac", "1", "-ar", "16000", "-c:a", "libopus", "-b:a", "48k", out,
  ], { signal, timeout: 300000 });
  if ((await stat(out)).size > 64000000) throw new Error("Oversized audio");
  return readFile(out, { signal });
}

export async function youtubeAudio(id, root, duration, signal) {
  if (!/^[\w-]{11}$/.test(id) || !(duration > 0 && duration <= maxDuration)) throw new Error("Invalid source");
  const dir = await mkdtemp(join(root, "speech-"));
  try {
    await execute("yt-dlp", [
      "--ignore-config", "--no-plugin-dirs", "--no-cache-dir", "--no-playlist", "--no-progress",
      "--js-runtimes", "node:" + process.execPath, "--abort-on-unavailable-fragments",
      "--match-filter", "duration <= 7140 & live_status!=is_live & live_status!=is_upcoming & live_status!=post_live",
      "--max-filesize", "256M", "--format", "ba[language^=ja]/ba[language=?ja]/ba[language=und]",
      "--output", "source.%(ext)s", "--print", "after_move:filepath", "--no-simulate",
      "--", "https://www.youtube.com/watch?v=" + id,
    ], {
      cwd: dir, signal, timeout: 600000,
      env: process.versions.electron ? { ...process.env, ELECTRON_RUN_AS_NODE: "1" } : process.env,
    });
    const source = (await readdir(dir)).find(name => /^source\.\w+$/.test(name));
    if (!source || (await stat(join(dir, source))).size > 256 * 1024 ** 2) throw new Error("Missing audio");
    return await prepareAudio(join(dir, source), dir, duration, signal);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
