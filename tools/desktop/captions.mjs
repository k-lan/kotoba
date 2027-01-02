import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fetchCaptions } from "../mining/youtube.mjs";
import { saveJson } from "./senses.mjs";

export function captionLibrary({ folder, temp, fetch = fetchCaptions }) {
  return async (id, signal, load = () => fetch(id, temp, signal)) => {
    const path = folder && join(folder, id + ".json");
    let found;
    try {
      found = await load();
    } catch (error) {
      const saved = path && await readFile(path, "utf8").then(JSON.parse).catch(() => undefined);
      if (!saved) throw error;
      return saved.cues;
    }
    if (path && found.cues.length) await saveJson(path, { ...found, savedMs: Date.now() }).catch(error => console.error(error));
    return found.cues;
  };
}
