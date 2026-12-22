import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { groupWords, writeLines } from "../mining/group.mjs";
import { azureWords, youtubeAudio } from "../mining/speech.mjs";
import { saveJson } from "./senses.mjs";

const speechRate = 0.10;
const linesRate = 0.45;
const price = (duration, rate) => "約 $" + (duration / 3600 * rate).toFixed(2);

async function cached(path, duration) {
  try {
    const data = JSON.parse(await readFile(path, "utf8"));
    if (Math.abs(data.duration - duration) < 0.5) return data;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function localCues(data, duration) {
  return { cues: groupWords(data.words, duration, undefined, data.pauses), localGrouping: true };
}

export function subtitleService({ temp, cache, available, suggest, extract = youtubeAudio, recognize, parse = azureWords, log = () => {} }) {
  let job;
  function timed({ reply, pauses }, duration) {
    const words = parse(reply);
    groupWords(words, duration);
    return { duration, words, pauses };
  }
  async function recover(path, id, duration) {
    try {
      const saved = await cached(path, duration);
      return saved && timed(saved, duration);
    } catch (error) {
      log(id, "saved transcript", error);
    }
  }
  async function run(id, duration, action, state) {
    const { signal } = state.controller;
    const path = join(cache, id + ".ja.mai25.json");
    const received = join(cache, id + ".received.json");
    let data = action === "refresh" ? undefined : await cached(path, duration);
    if (!data && action === "load") {
      data = await recover(received, id, duration);
      if (data) await saveJson(path, data);
    } else if (data?.lines || data && action === "load") {
      if (data.lines) return { cues: groupWords(data.words, duration, data.lines, data.pauses) };
      return localCues(data, duration);
    }
    if (!data) {
      if (action === "regroup") return { error: "保存した文字起こしが見つかりません。AI字幕を開き直してください。" };
      if (!await available(signal)) return { error: "字幕生成サーバーを確認してください。Cloudflare に Azure Speech の設定が必要です。" };
      signal.throwIfAborted();
      state.stage = "音声を取得中";
      const { audio, pauses } = await extract(id, temp, duration, signal);
      signal.throwIfAborted();
      state.stage = "文字起こし中";
      const reply = await recognize(audio, AbortSignal.any([signal, AbortSignal.timeout(600000)]));
      state.stage = "文字起こしを保存中";
      await saveJson(received, { duration, pauses, reply });
      data = timed({ reply, pauses }, duration);
      await saveJson(path, data);
    }
    await rm(received, { force: true });
    state.stage = "文を整理中";
    const began = Date.now();
    let requests = 0;
    let slowest = 0;
    async function ask(section, signal) {
      const sent = Date.now();
      requests++;
      const lines = await suggest(section, signal);
      slowest = Math.max(slowest, Date.now() - sent);
      return lines;
    }
    try {
      const lines = await writeLines(data.words, ask, signal, n => { state.stage = "文を整理中 " + n + "%"; }, data.pauses);
      signal.throwIfAborted();
      log(id, "文を整理中", lines.length + " lines from " + requests + " requests in " + (Date.now() - began) + " ms, slowest " + slowest + " ms");
      const cues = groupWords(data.words, duration, lines, data.pauses);
      const { ends, ...rest } = data;
      await saveJson(path, { ...rest, lines });
      return { cues };
    } catch (error) {
      signal.throwIfAborted();
      log(id, state.stage, error);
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
    if (!["load", "regroup", "refresh", "price"].includes(action) || !Number.isFinite(duration) || duration <= 0 || duration > 7140)
      return { error: "119分以内の通常動画を選択してください。" };
    if (action === "price") {
      const saved = await cached(join(cache, id + ".ja.mai25.json"), duration);
      const received = !saved && await recover(join(cache, id + ".received.json"), id, duration);
      return { load: saved ? "" : received ? price(duration, linesRate) : price(duration, speechRate + linesRate),
        refresh: price(duration, speechRate + linesRate), regroup: price(duration, linesRate) };
    }
    if (job) return { error: "字幕を生成中です。" };
    job = { id, controller: new AbortController(), stage: "準備中" };
    try {
      return await run(id, duration, action, job);
    } catch (error) {
      if (job.controller.signal.aborted) return { error: "生成を中止しました。" };
      log(id, job.stage, error);
      if (job.stage === "文字起こしを保存中") return { error: "文字起こしを読み取れませんでした。受信したデータは保存しました。" };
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
