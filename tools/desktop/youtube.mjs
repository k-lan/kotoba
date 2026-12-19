import { ipcRenderer } from "electron";
import { startYoutube } from "../../src/extension/youtube.tsx";

if (location.origin === "https://www.youtube.com" && process.isMainFrame) {
  window.addEventListener("DOMContentLoaded", () => {
    const { toggle, refresh } = startYoutube(message => ipcRenderer.invoke("mining", message));
    ipcRenderer.on("toggle", toggle);
    ipcRenderer.on("vocabulary", refresh);
    ipcRenderer.on("pause", () => document.querySelector("video")?.pause());
  }, { once: true });
}
