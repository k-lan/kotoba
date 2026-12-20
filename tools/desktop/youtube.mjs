import { annotator } from "../../src/features/vocabulary/annotate.ts";
import { ipcRenderer } from "electron";
import { startYoutube } from "../../src/youtube/youtube.tsx";

if (location.origin === "https://www.youtube.com" && process.isMainFrame) {
  window.addEventListener("DOMContentLoaded", () => {
    const { toggle } = startYoutube(message => ipcRenderer.invoke("mining", message), annotator);
    ipcRenderer.on("toggle", toggle);
    ipcRenderer.on("pause", () => document.querySelector("video")?.pause());
  }, { once: true });
}
