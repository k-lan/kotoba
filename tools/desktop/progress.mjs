import { readFileSync, writeFileSync } from "node:fs";
import { playerPage, validId, videoLink } from "./policy.mjs";

function video(url) {
  const page = playerPage(url);
  return page && new URL(url).pathname.startsWith("/watch") && validId(page.site, page.id) ? page : undefined;
}

function read(path) {
  try {
    const { site = "youtube", id, title, time } = JSON.parse(readFileSync(path, "utf8"));
    if (validId(site, id) && typeof title === "string" && Number.isFinite(time)) return { site, id, title, time };
  } catch {
    return;
  }
}

export function watchProgress(path) {
  let current = read(path);
  return {
    get current() { return current; },
    save(url, message) {
      const { site, id } = video(url) ?? {};
      const { title, time, duration } = message ?? {};
      if (!id || message?.id !== id || typeof title !== "string" || !(time >= 0 && time <= duration) || !Number.isFinite(duration)) return false;
      if (duration - time < 10) {
        if (current?.id !== id) return false;
        current = undefined;
      } else current = { site, id, title: title.slice(0, 200) || "YouTube", time };
      writeFileSync(path, JSON.stringify(current ?? null), { mode: 0o600 });
      return true;
    },
    link(url) {
      if (!current || video(url)?.id === current.id) return;
      return videoLink(current.site, current.id, current.time);
    },
  };
}
