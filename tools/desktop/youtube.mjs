import { annotator } from "../../src/features/vocabulary/annotate.ts";
import { applyMark } from "../../src/features/vocabulary/data.ts";
import { ipcRenderer } from "electron";
import { startYoutube } from "../../src/youtube/youtube.tsx";

const player = () => document.querySelector("#movie_player video.html5-main-video");

function reportProgress() {
  const video = player();
  const id = new URL(location.href).searchParams.get("v");
  if (location.pathname !== "/watch" || !id || !video?.duration || video.closest(".ad-showing,.ad-interrupting")) return;
  const title = document.title.replace(/^\(\d+\) /, "").replace(/ - YouTube$/, "");
  ipcRenderer.send("progress", { id, title, time: video.currentTime, duration: video.duration });
}

if (location.origin === "https://www.youtube.com" && process.isMainFrame) {
  window.addEventListener("DOMContentLoaded", () => {
    const { toggle } = startYoutube(message => ipcRenderer.invoke("mining", message), { annotator, applyMark });
    ipcRenderer.on("toggle", toggle);
    ipcRenderer.on("pause", () => document.querySelector("video")?.pause());
    document.addEventListener("pause", event => { if (event.target === player()) reportProgress(); }, true);
    setInterval(() => { if (player()?.paused === false) reportProgress(); }, 5000);
  }, { once: true });
}
