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
