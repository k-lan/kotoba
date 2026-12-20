import { youtubeOrigin, type Clip, type Source } from "../features/mining/index.ts";

function recordable(video: HTMLVideoElement): video is HTMLVideoElement & { captureStream(): MediaStream } {
  return "captureStream" in video && typeof video.captureStream === "function";
}

async function seek(video: HTMLVideoElement, time: number, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!video.seeking && Math.abs(video.currentTime - time) < 0.001) return;
  await new Promise<void>((resolve, reject) => {
    const done = () => {
      signal.removeEventListener("abort", done);
      video.removeEventListener("seeked", done);
      if (signal.aborted) reject(signal.reason);
      else resolve();
    };
    signal.addEventListener("abort", done);
    video.addEventListener("seeked", done);
    video.currentTime = time;
  });
}

async function frame(video: HTMLVideoElement) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(video.videoWidth, 960);
  canvas.height = Math.round(canvas.width * video.videoHeight / video.videoWidth);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("画像を取得できません。");
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise<File>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(new File([blob], "sentence.jpg", { type: "image/jpeg" }));
      else reject(new Error("画像を取得できません。"));
    }, "image/jpeg", 0.9);
  });
}

async function record(video: HTMLVideoElement, end: number, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!recordable(video)) throw new Error("このブラウザでは録音できません。");
  const stream = video.captureStream();
  try {
    const tracks = stream.getAudioTracks();
    if (!tracks.length) throw new Error("音声トラックがありません。");
    const recorder = new MediaRecorder(new MediaStream(tracks), { mimeType: "audio/webm;codecs=opus" });
    const parts: Blob[] = [];
    return await new Promise<File>((resolve, reject) => {
      let timer = 0;
      const stop = () => {
        clearInterval(timer);
        video.removeEventListener("seeking", stop);
        signal.removeEventListener("abort", stop);
        if (recorder.state !== "inactive") recorder.stop();
      };
      recorder.ondataavailable = e => parts.push(e.data);
      recorder.onerror = () => { stop(); reject(new Error("録音できません。")); };
      recorder.onstop = () => {
        stop();
        if (signal.aborted) return reject(signal.reason);
        const audio = new File(parts, "sentence.webm", { type: "audio/webm" });
        if (!audio.size || Math.abs(video.currentTime - end) > 0.25) return reject(new Error("録音が中断されました。"));
        resolve(audio);
      };
      video.addEventListener("seeking", stop, { once: true });
      recorder.start();
      signal.addEventListener("abort", stop);
      timer = window.setInterval(() => {
        if (video.ended || video.currentTime >= end || video.paused) stop();
      }, 20);
      video.play().catch(error => { stop(); reject(error); });
    });
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}

export function streamingSource(video: HTMLVideoElement, id: string, active: () => boolean): Source {
  const position = video.currentTime;
  const rate = video.playbackRate;
  let last: { start: number; end: number; audio: File } | undefined;
  let pending = Promise.resolve();
  async function capture(clip: Clip, cancel: AbortSignal) {
    const signal = AbortSignal.any([cancel, AbortSignal.timeout(90000)]);
    signal.throwIfAborted();
    if (!active() || video.mediaKeys) throw new Error("この動画は切り出せません。");
    try {
      video.pause();
      await seek(video, clip.frame, signal);
      const image = await frame(video);
      if (!last || last.start !== clip.start || last.end !== clip.end) {
        await seek(video, clip.start, signal);
        video.playbackRate = 1;
        const audio = await record(video, clip.end, signal);
        last = { start: clip.start, end: clip.end, audio };
      }
      signal.throwIfAborted();
      if (!active()) throw new Error("動画が変更されました。");
      return { audio: last.audio, image, origin: youtubeOrigin(id, clip) };
    } finally {
      if (active()) {
        video.pause();
        video.playbackRate = rate;
        video.currentTime = position;
      }
    }
  }
  return {
    duration: video.duration,
    capture(clip, signal) {
      const result = pending.then(() => capture(clip, signal));
      pending = result.then(() => {}, () => {});
      return result;
    },
  };
}
