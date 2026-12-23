import { readFileSync, writeFileSync } from "node:fs";
import { youtubeOrigin, youtubePage } from "./policy.mjs";

function video(url) {
  if (!youtubePage(url)) return;
  const { pathname, searchParams } = new URL(url);
  const id = searchParams.get("v");
  return pathname === "/watch" && /^[\w-]{11}$/.test(id ?? "") ? id : undefined;
}

function read(path) {
  try {
    const { id, title, time } = JSON.parse(readFileSync(path, "utf8"));
    if (/^[\w-]{11}$/.test(id) && typeof title === "string" && Number.isFinite(time)) return { id, title, time };
  } catch {
    return;
  }
}

export function watchProgress(path) {
  let current = read(path);
  return {
    get current() { return current; },
    save(url, message) {
      const id = video(url);
      const { title, time, duration } = message ?? {};
      if (!id || message?.id !== id || typeof title !== "string" || !(time >= 0 && time <= duration) || !Number.isFinite(duration)) return false;
      if (duration - time < 10) {
        if (current?.id !== id) return false;
        current = undefined;
      } else current = { id, title: title.slice(0, 200) || "YouTube", time };
      writeFileSync(path, JSON.stringify(current ?? null), { mode: 0o600 });
      return true;
    },
    link(url) {
      if (!current || video(url) === current.id) return;
      return youtubeOrigin + "/watch?v=" + current.id + "&t=" + Math.floor(current.time) + "s";
    },
  };
}
