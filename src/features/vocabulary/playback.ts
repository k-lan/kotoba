type Span = { id: string; startMs: number; endMs: number };
export function encounters(lines: Span[]) {
  let last: number | undefined;
  const watched = new Map<string, number>();
  const counted = new Set<string>();
  function reset() {
    watched.clear();
    counted.clear();
    last = undefined;
  }
  function tick(at: number, speed: number) {
    const from = last;
    last = at;
    const events: { context: string; playedMs: number; speed: number }[] = [];
    if (from === undefined || at <= from || at - from > 1000 * speed) return events;
    for (const line of lines) {
      if (line.startMs >= at) break;
      if (line.endMs <= from || counted.has(line.id) || !(line.endMs > line.startMs)) continue;
      const overlap = Math.min(at, line.endMs) - Math.max(from, line.startMs);
      const played = (watched.get(line.id) ?? 0) + overlap;
      watched.set(line.id, played);
      if (played >= 0.7 * (line.endMs - line.startMs)) {
        counted.add(line.id);
        events.push({ context: line.id, playedMs: Math.round(played), speed });
      }
    }
    return events;
  }
  return {
    tick,
    reset,
    pause: () => {
      last = undefined;
    },
  };
}

export function watch(node: HTMLVideoElement, lines: Span[], send: (kind: string, data: object) => void) {
  const stream = encounters(lines);
  const abort = new AbortController();
  const options = { signal: abort.signal };
  const track = node.addTextTrack("subtitles", "日本語", "ja");
  const listen = () => {
    if (node.paused || node.seeking || node.muted || node.volume === 0 || document.hidden) {
      stream.pause();
      return;
    }
    for (const event of stream.tick(node.currentTime * 1000, node.playbackRate)) {
      send("exposure", { ...event, mode: "listening", subtitles: track.mode === "showing" });
    }
  };
  node.addEventListener("timeupdate", listen, options);
  node.addEventListener("playing", listen, options);
  node.addEventListener("volumechange", listen, options);
  node.addEventListener("pause", stream.pause, options);
  node.addEventListener("seeking", stream.reset, options);
  document.addEventListener("visibilitychange", stream.pause, options);
  return { track, stop: () => abort.abort() };
}
