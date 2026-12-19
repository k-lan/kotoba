import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const execute = promisify(execFile);
const picture = "bv[height<=720][vcodec^=avc1]";
const format = [picture + "+ba[language^=ja]", picture + "+ba", "b[height<=720]", "bv[height<=720]+ba"];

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

export async function youtube(id, dir, signal, maxBytes) {
  if (!/^[\w-]{11}$/.test(id)) throw new Error("Invalid YouTube video ID");
  const media = maxBytes ? [
    "--max-filesize", String(maxBytes), "--abort-on-unavailable-fragments",
    "--format", format.join("/"), "--merge-output-format", "mkv", "--remux-video", "mkv",
  ] : ["--skip-download"];
  const { stdout } = await execute("yt-dlp", [
    "--ignore-config", "--no-plugin-dirs", "--no-cache-dir", "--no-playlist", "--no-progress",
    "--js-runtimes", "node:" + process.execPath, ...media,
    "--match-filter", "live_status!=is_live & live_status!=is_upcoming & live_status!=post_live",
    "--write-subs", "--write-auto-subs", "--sub-langs", "ja.*", "--sub-format", "json3",
    "--extractor-args", "youtube:skip=translated_subs", "--ignore-errors",
    "--output", "video.%(ext)s", "--no-simulate",
    "--print", "video:[%(.{title,language})j,%(subtitles.ja.0.ext&true|false)s]",
    "--", "https://www.youtube.com/watch?v=" + id,
  ], {
    cwd: dir, signal, timeout: maxBytes ? 1800000 : 30000,
    env: process.versions.electron ? { ...process.env, ELECTRON_RUN_AS_NODE: "1" } : process.env,
  });
  if (!stdout.trim() || (maxBytes && (await stat(join(dir, "video.mkv"))).size > maxBytes))
    throw new Error("Missing or oversized video");
  const [{ title, language }, hasManualJa] = JSON.parse(stdout);
  return { title, language, track: await japaneseTrack(dir, hasManualJa) };
}

export async function fetchCaptions(id, root, signal) {
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(join(root, "captions-"));
  try {
    const { track } = await youtube(id, dir, signal);
    return track?.cues ?? [];
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
