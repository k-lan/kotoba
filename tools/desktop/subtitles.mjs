import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { groupWords, suggestBreaks } from "../mining/group.mjs";
import { youtubeAudio } from "../mining/speech.mjs";

async function cached(path, duration) {
  try {
    const data = JSON.parse(await readFile(path, "utf8"));
    if (Math.abs(data.duration - duration) < 0.5) return data;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function localCues(data, duration) {
  return { cues: groupWords(data.words, duration, new Set(), data.pauses), localGrouping: true };
}

async function save(path, data) {
  await writeFile(path + ".tmp", JSON.stringify(data), { mode: 0o600 });
  await rename(path + ".tmp", path);
}

export function subtitleService({ temp, cache, available, confirm, suggest, extract = youtubeAudio, recognize }) {
  let job;
  async function run(id, duration, action, state) {
    const { signal } = state.controller;
    const path = join(cache, id + ".ja.mai25.json");
    let data = action === "refresh" ? undefined : await cached(path, duration);
    if (data?.ends) return { cues: groupWords(data.words, duration, new Set(data.ends), data.pauses) };
    if (data && action === "load") return localCues(data, duration);
    if (!data) {
      if (action === "regroup") return { error: "保存した文字起こしが見つかりません。AI字幕を開き直してください。" };
      if (!await available(signal)) return { error: "字幕生成サーバーを確認してください。Cloudflare に Azure Speech の設定が必要です。" };
      signal.throwIfAborted();
      if (!await confirm(duration)) return { error: "生成を中止しました。" };
      signal.throwIfAborted();
      state.stage = "音声を取得中";
      const { audio, pauses } = await extract(id, temp, duration, signal);
      signal.throwIfAborted();
      state.stage = "文字起こし中";
      const words = await recognize(audio, AbortSignal.any([signal, AbortSignal.timeout(600000)]));
      groupWords(words, duration);
      data = { duration, words, pauses };
      await mkdir(cache, { recursive: true, mode: 0o700 });
      await save(path, data);
    }
    state.stage = "文を整理中";
    try {
      const hints = await suggestBreaks(data.words, suggest, signal, n => { state.stage = "文を整理中 " + n + "%"; });
      signal.throwIfAborted();
      const cues = groupWords(data.words, duration, hints, data.pauses);
      await save(path, { ...data, ends: [...hints] });
      return { cues };
    } catch {
      signal.throwIfAborted();
      return localCues(data, duration);
    }
  }
  function cancel() {
    job?.controller.abort();
  }
  async function request({ id, action, duration }) {
    if (!/^[\w-]{11}$/.test(id)) return { error: "動画を確認してください。" };
    if (action === "cancel" || action === "status") {
      if (job?.id !== id) return { stage: "" };
      if (action === "cancel") cancel();
      return { stage: job.stage };
    }
    if (!["load", "regroup", "refresh"].includes(action) || !Number.isFinite(duration) || duration <= 0 || duration > 7140)
      return { error: "119分以内の通常動画を選択してください。" };
    if (job) return { error: "字幕を生成中です。" };
    job = { id, controller: new AbortController(), stage: "準備中" };
    try {
      return await run(id, duration, action, job);
    } catch (error) {
      if (job.controller.signal.aborted) return { error: "生成を中止しました。" };
      if (job.stage === "音声を取得中") return { error: "日本語音声を取得できません。動画と yt-dlp、FFmpeg を確認してください。" };
      if (job.stage === "文字起こし中") {
        const status = /^Speech HTTP \d+$/.test(error.message) ? " (" + error.message + ")" : "";
        return { error: "時間付きの文字起こしを取得できませんでした。" + status };
      }
      return { error: "生成字幕を読み込めませんでした。" };
    } finally {
      job = undefined;
    }
  }
  return { request, cancel, leave(id) { if (job && job.id !== id) cancel(); } };
}
