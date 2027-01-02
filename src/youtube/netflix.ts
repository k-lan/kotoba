export function watchManifests(found: (id: string, url: string) => void) {
  const { parse, stringify } = JSON;
  const formats = ["imsc1.1", "webvtt-lssdh-ios8"];
  Object.assign(JSON, {
    stringify(value: unknown, ...rest: []) {
      if (value && typeof value === "object" && "url" in value && /manifest/i.test(String(value.url))) {
        for (const part of Object.values<unknown>(value)) {
          if (!part || typeof part !== "object" || !("profiles" in part) || !Array.isArray(part.profiles)) continue;
          const { profiles } = part;
          profiles.push(...formats.filter(format => !profiles.includes(format)));
          if ("showAllSubDubTracks" in part) part.showAllSubDubTracks = true;
        }
      }
      return stringify(value, ...rest);
    },
    parse(text: string, ...rest: []) {
      const value = parse(text, ...rest);
      const manifest = value?.result;
      if (manifest?.movieId && Array.isArray(manifest.timedtexttracks)) {
        let chosen = "";
        for (const track of manifest.timedtexttracks) {
          if (!/^ja\b/.test(track.language) || track.isNoneTrack || track.isForcedNarrative) continue;
          const file = formats.map(format => track.ttDownloadables?.[format]).find(Boolean);
          const url = file?.urls?.[0]?.url ?? Object.values(file?.downloadUrls ?? {})[0];
          if (typeof url === "string" && (!chosen || track.rawTrackType === "closedcaptions")) chosen = url;
        }
        if (chosen) found(String(manifest.movieId), chosen);
      }
      return value;
    },
  });
}

export function seekNetflix(ms: number) {
  const players = Reflect.get(window, "netflix")?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer;
  const id = players?.getAllPlayerSessionIds().find((name: string) => name.startsWith("watch"));
  if (id) players.getVideoPlayerBySessionId(id).seek(ms);
}
