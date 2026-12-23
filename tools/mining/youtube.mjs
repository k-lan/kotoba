import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

export const execute = promisify(execFile);
const filter = "live_status!=is_live & live_status!=is_upcoming & live_status!=post_live";

export async function download(id, dir, maxDuration, args, options) {
  if (!/^[\w-]{11}$/.test(id)) throw new Error("Invalid YouTube video ID");
  const { stdout } = await execute("yt-dlp", [
    "--ignore-config", "--no-plugin-dirs", "--no-cache-dir", "--no-playlist", "--no-progress", "--no-simulate",
    "--js-runtimes", "node:" + process.execPath,
    "--match-filter", (maxDuration ? "duration <= " + maxDuration + " & " : "") + filter,
    ...args, "--", "https://www.youtube.com/watch?v=" + id,
  ], {
    cwd: dir, ...options,
    env: process.versions.electron ? { ...process.env, ELECTRON_RUN_AS_NODE: "1" } : process.env,
  });
  return stdout;
}

export function parseCaptions({ events }, automatic) {
  const cues = [];
  for (const { tStartMs, dDurationMs, segs } of events) {
    if (!Number.isSafeInteger(tStartMs) || tStartMs < 0 || !Number.isSafeInteger(dDurationMs) ||
      dDurationMs <= 0 || !Array.isArray(segs)) continue;
    const text = segs.map(segment => segment.utf8).join("").trim();
    if (!text) continue;
    cues.push({ start: tStartMs / 1000, end: (tStartMs + dDurationMs) / 1000, text });
  }
  cues.sort((a, b) => a.start - b.start);
  if (automatic) {
    for (let i = 1; i < cues.length; i++) {
      const previous = cues[i - 1];
      previous.end = Math.min(previous.end, cues[i].start);
    }
  }
  return cues.filter(cue => cue.end > cue.start);
}

export async function japaneseTrack(dir, hasManualJa) {
  let fallback;
  for (const name of await readdir(dir)) {
    if (!/^video\.ja(-[\w-]+)?\.json3$/.test(name)) continue;
    if (name === "video.ja.json3" && !hasManualJa) continue;
    const automatic = name === "video.ja-orig.json3";
    const path = join(dir, name);
    if ((await stat(path)).size > 16 * 1024 ** 2) continue;
    try {
      const cues = parseCaptions(JSON.parse(await readFile(path, "utf8")), automatic);
      if (!cues.length) continue;
      const title = automatic ? "日本語（自動生成）" : "日本語";
      const track = { index: -1, language: "ja", title, codec: "youtube", cues };
      if (!automatic) return track;
      fallback = track;
    } catch (error) {
      if (!(error instanceof SyntaxError || error instanceof TypeError)) throw error;
    }
  }
  return fallback;
}

export async function youtube(id, dir, signal) {
  const stdout = await download(id, dir, 0, [
    "--skip-download", "--write-subs", "--write-auto-subs", "--sub-langs", "ja.*", "--sub-format", "json3",
    "--extractor-args", "youtube:skip=translated_subs", "--ignore-errors",
    "--output", "video.%(ext)s",
    "--print", "video:[%(.{title,language})j,%(subtitles.ja.0.ext&true|false)s]",
  ], { signal, timeout: 30000 });
  if (!stdout.trim()) throw new Error("Missing video");
  const [{ title, language }, hasManualJa] = JSON.parse(stdout);
  return { title, language, track: await japaneseTrack(dir, hasManualJa) };
}

export async function fetchCaptions(id, root, signal) {
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(join(root, "captions-"));
  try {
    const { title, track } = await youtube(id, dir, signal);
    return { title, automatic: track?.title === "日本語（自動生成）", cues: track?.cues ?? [] };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
