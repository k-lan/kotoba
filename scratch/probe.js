(() => {
  const say = (kind, value) => window.webkit.messageHandlers.probe.postMessage(kind + " " + JSON.stringify(value));
  const { parse, stringify } = JSON;
  const formats = ["imsc1.1", "webvtt-lssdh-ios8"];
  const files = new Map();
  JSON.stringify = function (value, ...rest) {
    if (value && typeof value === "object" && /manifest/i.test(String(value.url ?? ""))) {
      for (const part of Object.values(value)) {
        if (!Array.isArray(part?.profiles)) continue;
        part.profiles.push(...formats.filter(format => !part.profiles.includes(format)));
        if ("showAllSubDubTracks" in part) part.showAllSubDubTracks = true;
        say("manifest-request", { profiles: part.profiles.length, all: part.showAllSubDubTracks });
      }
    }
    return stringify(value, ...rest);
  };
  JSON.parse = function (...args) {
    const value = parse(...args);
    const manifest = value?.result;
    if (manifest?.movieId && Array.isArray(manifest.timedtexttracks)) {
      const japanese = manifest.timedtexttracks.filter(track => /^ja\b/.test(track.language));
      say("manifest", { id: manifest.movieId, drm: !!manifest.video_tracks?.[0]?.drmHeader || manifest.hasDrmStreams, tracks: manifest.timedtexttracks.length,
        japanese: japanese.map(track => ({ type: track.rawTrackType, forced: track.isForcedNarrative, hydrated: track.hydrated,
          formats: Object.entries(track.ttDownloadables ?? {}).map(([name, file]) => [name, !!file.urls, !!file.downloadUrls]) })) });
      for (const track of japanese) for (const format of formats) {
        const file = track.ttDownloadables?.[format];
        const url = file?.urls?.[0]?.url ?? Object.values(file?.downloadUrls ?? {})[0];
        if (url && !files.has(String(manifest.movieId))) files.set(String(manifest.movieId), { url, format });
      }
    }
    return value;
  };
  navigator.requestMediaKeySystemAccess?.("com.apple.fps", [{ initDataTypes: ["sinf", "skd", "cenc"], videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.640028"', robustness: "" }] }])
    .then(() => say("fairplay", "available"), error => say("fairplay", String(error)));
  say("start", { path: location.pathname, agent: navigator.userAgent, eme: !!navigator.requestMediaKeySystemAccess, webkitKeys: !!window.WebKitMediaKeys });
  const done = new Set();
  const api = () => window.netflix?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer;
  setInterval(async () => {
    const id = /^\/watch\/(\d+)/.exec(location.pathname)?.[1];
    if (!id) return;
    const video = document.querySelector("video");
    const problem = document.querySelector("[data-uia*='error'], .error-page, .nfp-fatal-error-view")?.textContent?.slice(0, 200);
    say("video", video ? { time: video.currentTime, ready: video.readyState, width: video.videoWidth, paused: video.paused, keys: !!(video.mediaKeys || video.webkitKeys), error: video.error?.message, problem } : { none: true, problem });
    const file = files.get(id);
    if (file && !done.has("text" + id)) {
      done.add("text" + id);
      try {
        const text = await (await fetch(file.url)).text();
        say("subtitles", { format: file.format, bytes: text.length, lines: (text.match(/<p[\s>]|-->/g) ?? []).length, ruby: /ruby/i.test(text), images: /\.png|<image|smpte:backgroundImage/i.test(text), head: text.slice(0, 120) });
      } catch (error) { say("subtitles", String(error)); }
    }
    if (video && video.currentTime > 5 && !video.paused && !done.has("control" + id)) {
      done.add("control" + id);
      const box = video.closest("[data-uia='player']");
      const chain = [];
      for (let node = video; node && chain.length < 9; node = node.parentElement) chain.push([node.tagName, node.dataset.uia, String(node.className).slice(0, 60)]);
      say("page", { box: !!box, chain, title: [...document.querySelectorAll("[data-uia='video-title'] *")].length, captions: !!document.querySelector(".player-timedtext") });
      const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
      video.pause();
      await pause(1500);
      const paused = video.paused;
      await video.play().catch(error => say("play", String(error)));
      const before = video.currentTime;
      const session = api()?.getAllPlayerSessionIds().find(name => name.startsWith("watch"));
      if (session) api().getVideoPlayerBySessionId(session).seek((before + 30) * 1000);
      await pause(6000);
      say("control", { paused, session: !!session, moved: Math.round(video.currentTime - before), playing: !video.paused });
    }
  }, 5000);
})();
