import { execFile } from "node:child_process";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";
import { Resvg } from "@resvg/resvg-js";

export const lines = [
  { text: "今日はとても寒いですね。", target: "寒い", definition: "さむい\ncold\n\nIt's really cold today." },
  { text: "駅の前で友達を待っています。", target: "待つ", definition: "まつ\nto wait\n\nI'm waiting for a friend in front of the station." },
  { text: "昨日、新しい本を買いました。", target: "買う", definition: "かう\nto buy\n\nI bought a new book yesterday." },
  { text: "明日も雨が降るそうです。", target: "降る", definition: "ふる\nto fall\n\nI hear it will rain tomorrow too." },
].map((line, i) => ({ ...line, start: 1 + i * 4, end: 4 + i * 4 }));
const captions = [
  ...lines,
  { text: "文字起こしの内容です。", start: 16, end: 17 },
  { text: "この物語は、海の近くの小さな町で、毎日楽しく暮らしている家族の話です。", start: 17, end: 20 },
  { text: "朝になると、父は船に乗って魚を取りに行き、母は庭で花を育てています。", start: 20, end: 23 },
];
export const timedText = `<tt xmlns="http://www.w3.org/ns/ttml" ttp:tickRate="10000000"><body><div>` + captions.map(({ text, start, end }) =>
  `<p begin="${start * 1e7}t" end="${end * 1e7}t">${text}</p>`).join("") + "</div></body></tt>";
const duration = 23;
const speechFile = i => "tools/dev/speech/" + (i + 1) + ".mp3";
export const speech = i => readFileSync(speechFile(i));

export function picture(i) {
  const [sky, hill] = [["#9db8c9", "#5f7a5c"], ["#e0b98a", "#7d5f45"], ["#c4a7b5", "#5c5a73"]][i];
  return new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><rect width="960" height="540" fill="${sky}"/>
    <circle cx="${260 + i * 200}" cy="170" r="60" fill="#fff6dd"/><path d="M0 400Q240 260 480 390T960 350V540H0Z" fill="${hill}"/></svg>`).render().asPng();
}

const stamp = seconds => "00:00:" + String(seconds).padStart(2, "0") + ",000";

export async function sampleMedia(dir) {
  await mkdir(join(dir, "bin"), { recursive: true });
  const mkv = join(dir, "sample.mkv");
  const mp4 = join(dir, "sample.mp4");
  const srt = join(dir, "sample.srt");
  await writeFile(srt, captions.map(({ text, start, end }, i) =>
    [i + 1, stamp(start) + " --> " + stamp(end), text, ""].join("\n")).join("\n"));
  const delayed = lines.map(({ start }, i) => `[${i + 1}:a]adelay=${start * 1000}[a${i}]`).join(";");
  const mixed = lines.map((_, i) => `[a${i}]`).join("") + `amix=inputs=${lines.length}:normalize=0,apad=whole_dur=${duration}[a]`;
  const run = promisify(execFile);
  await run("ffmpeg", [
    "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24:duration=" + duration,
    ...lines.flatMap((_, i) => ["-i", speechFile(i)]), "-i", srt,
    "-filter_complex", delayed + ";" + mixed, "-map", "0:v", "-map", "[a]", "-map", lines.length + 1 + ":s",
    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-g", "24", "-c:a", "aac", "-c:s", "srt",
    "-metadata:s:a:0", "language=jpn", "-metadata:s:s:0", "language=jpn", "-t", String(duration), mkv,
  ]);
  await run("ffmpeg", ["-v", "error", "-y", "-i", mkv, "-map", "0:v", "-map", "0:a", "-c", "copy", "-movflags", "+faststart", mp4]);
  await writeFile(join(dir, "captions.json3"), JSON.stringify({ events: captions.map(({ text, start, end }) =>
    ({ tStartMs: start * 1000, dDurationMs: (end - start) * 1000, segs: [{ utf8: text }] })) }));
  const downloader = join(dir, "bin/yt-dlp");
  await writeFile(downloader, `#!/bin/sh\ncp "${join(dir, "captions.json3")}" video.ja.json3\necho '[{"title":"Sample","language":"ja"},true]'\n`);
  await chmod(downloader, 0o755);
  return { mkv, mp4, path: join(dir, "bin") + delimiter };
}
