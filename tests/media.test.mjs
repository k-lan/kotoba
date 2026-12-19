import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { audioClip, inspect, playback, screenshot, subtitles } from "../tools/mining/media.mjs";

const installed = ["ffmpeg", "ffprobe"].every(tool => spawnSync(tool, ["-version"]).status === 0);

test("multi-track MKV yields playable previews, timed text, MP3 and JPEG", {
  skip: installed ? false : "Requires local FFmpeg and ffprobe",
}, t => {
  const dir = mkdtempSync(join(tmpdir(), "kotoba-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "sample.mkv");
  const sub = join(dir, "sample.srt");
  writeFileSync(sub, "1\n00:00:00,300 --> 00:00:01,200\n朝です。\n");
  execFileSync("ffmpeg", [
    "-v", "error", "-f", "lavfi", "-i", "color=size=160x90:duration=2",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-i", sub,
    "-map", "0:v", "-map", "1:a", "-map", "1:a", "-map", "2:s",
    "-c:v", "libx264", "-c:a", "aac", "-c:s", "srt",
    "-metadata:s:a:0", "language=eng", "-metadata:s:a:1", "language=jpn", file,
  ]);
  return verify(file, dir);
});

async function verify(file, dir) {
  const { audio, video, subtitles: tracks } = await inspect(file);
  assert.equal(audio[1].language, "jpn");
  assert.match((await subtitles(file, tracks[0])).toString(), /朝です。/);
  assert.deepEqual((await screenshot(file, video, 0.6)).subarray(0, 2), Buffer.from([255, 216]));
  const mp3 = await audioClip(file, audio[1], 0.3, 1.2);
  const recording = join(dir, "sentence.mp3");
  writeFileSync(recording, mp3);
  const data = execFileSync("ffprobe", [
    "-v", "error", "-show_entries", "stream=codec_name,duration", "-of", "json", recording,
  ]);
  const [stream] = JSON.parse(data).streams;
  assert.equal(stream.codec_name, "mp3");
  assert.ok(Math.abs(Number(stream.duration) - 0.9) < 0.08);
  for (const compatible of [true, false]) {
    const output = join(dir, compatible + ".mp4");
    await playback(file, output, video, audio[1], compatible);
    const streams = execFileSync("ffprobe", [
      "-v", "error", "-show_entries", "stream=codec_name", "-of", "csv=p=0", output,
    ]);
    assert.equal(streams.toString().trim(), "h264\naac");
  }
}
