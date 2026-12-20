import { maxClipMs } from "../../src/contracts.ts";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);
const input = ["-v", "error", "-protocol_whitelist", "file", "-f", "matroska"];
const options = { maxBuffer: 16 * 1024 * 1024, timeout: 60000 };

export async function inspect(file, signal) {
  const { stdout } = await execute("ffprobe", [
    ...input, "-i", file, "-of", "json", "-show_entries",
    "format=duration:stream=index,codec_type,codec_name:stream_tags=language,title:stream_disposition=attached_pic",
  ], { ...options, signal });
  const { streams, format } = JSON.parse(stdout);
  const duration = Math.floor(Number(format.duration) * 1000) / 1000;
  const video = streams.find(s => s.codec_type === "video" && !s.disposition.attached_pic);
  const audio = streams.filter(s => s.codec_type === "audio");
  const subtitles = streams.filter(s => s.codec_type === "subtitle" &&
    ["subrip", "ass", "ssa", "webvtt", "text"].includes(s.codec_name));
  if (!video || !audio.length || !Number.isFinite(duration) || duration <= 0)
    throw new Error("Missing video, audio or timing");
  const track = s => ({
    index: s.index, codec: s.codec_name ?? "unknown", language: s.tags?.language ?? "", title: s.tags?.title ?? "",
  });
  return { duration, video: track(video), audio: audio.map(track), subtitles: subtitles.map(track) };
}

export async function playback(file, output, video, audio, compatible, signal) {
  const picture = compatible
    ? ["-vf", "scale=-2:min(720\\,ih)", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "22"]
    : ["-c:v", "copy", ...(video.codec === "hevc" ? ["-tag:v", "hvc1"] : [])];
  const sound = !compatible && ["aac", "opus", "mp3"].includes(audio.codec)
    ? ["-c:a", "copy"] : ["-c:a", "aac", "-ac", "2"];
  await execute("ffmpeg", [
    "-nostdin", ...input, "-i", file, "-map", "0:" + video.index, "-map", "0:" + audio.index,
    "-map_metadata", "-1", "-map_chapters", "-1", ...picture, ...sound, output,
  ], { ...options, timeout: 1800000, signal });
}

async function extract(file, track, start, args, signal) {
  const { stdout } = await execute("ffmpeg", [
    "-nostdin", ...input, ...(start ? ["-ss", String(start)] : []), "-i", file,
    "-map", "0:" + track.index, "-map_metadata", "-1", "-map_chapters", "-1", ...args, "pipe:1",
  ], { ...options, encoding: "buffer", signal });
  if (!stdout.length) throw new Error("Empty track");
  return stdout;
}

export function subtitles(file, track, signal) {
  return extract(file, track, 0, ["-f", "srt"], signal);
}

export function audioClip(file, track, start, end, signal) {
  return extract(file, track, start, [
    "-t", String(end - start), "-ac", "1", "-c:a", "libmp3lame", "-b:a", "128k", "-f", "mp3",
  ], signal);
}

export function screenshot(file, track, time, signal) {
  return extract(file, track, time, [
    "-frames:v", "1", "-vf", "scale=min(960\\,iw):-2", "-q:v", "3", "-c:v", "mjpeg", "-f", "image2pipe",
  ], signal);
}

export async function trackResponse({ info, file, dir }, action, query, signal) {
  const selected = track => String(track.index) === query.get("track");
  const invalid = message => new Response(message, { status: 400 });
  let error = "切り出せませんでした。時間を調整してください。";
  try {
    if (action === "subtitles") {
      const track = info.subtitles.find(selected);
      if (!track) return invalid("テキスト字幕を選択してください。");
      error = "字幕を読み込めません。字幕ファイルを追加してください。";
      return new Response(await subtitles(file, track, signal), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    const audio = info.audio.find(selected);
    if (!audio) return invalid("音声トラックを選択してください。");
    if (action === "play") {
      error = "再生の準備に失敗しました。互換モードをお試しください。";
      const video = join(dir, randomUUID() + ".mp4");
      await playback(file, video, info.video, audio, query.has("compatible"), signal);
      return { video };
    }
    const start = Number(query.get("start") ?? NaN);
    const end = Number(query.get("end") ?? NaN);
    const frame = Number(query.get("frame") ?? NaN);
    if (!(start >= 0 && end > start && end <= info.duration && end - start <= maxClipMs / 1000 &&
      frame >= start && frame < end)) return invalid("動画内の60秒以内の範囲と画像を選択してください。");
    if (action === "audio") return new Response(await audioClip(file, audio, start, end, signal),
      { headers: { "Content-Type": "audio/mpeg" } });
    if (action === "image") return new Response(await screenshot(file, info.video, frame, signal),
      { headers: { "Content-Type": "image/jpeg" } });
    return new Response("Unknown action.", { status: 404 });
  } catch (e) {
    if (e.code === "ENOENT") error = "FFmpegとffprobeをインストールし、再起動してください。";
    return new Response(error, { status: 422 });
  }
}
