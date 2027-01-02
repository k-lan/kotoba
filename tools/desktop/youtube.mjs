import { annotator } from "../../src/features/vocabulary/annotate.ts";
import { applyMark } from "../../src/features/vocabulary/data.ts";
import { contextBridge, ipcRenderer } from "electron";
import { seekNetflix, watchManifests } from "../../src/youtube/netflix.ts";
import { netflix, youtube } from "../../src/youtube/site.ts";
import { startPlayer } from "../../src/youtube/youtube.tsx";

function connect(found) {
  contextBridge.executeInMainWorld({ func: watchManifests, args: [found] });
  return { seek: ms => contextBridge.executeInMainWorld({ func: seekNetflix, args: [ms] }) };
}

const sites = { "https://www.youtube.com": () => youtube, "https://www.netflix.com": () => netflix(connect) };

if (Object.hasOwn(sites, location.origin) && process.isMainFrame) {
  const site = sites[location.origin]();
  const player = () => site.player()?.querySelector("video");
  function reportProgress() {
    const video = player();
    const id = site.id();
    if (!id || !video?.duration || site.busy(site.player())) return;
    ipcRenderer.send("progress", { id, title: site.title(), time: video.currentTime, duration: video.duration });
  }
  window.addEventListener("DOMContentLoaded", () => {
    const { toggle } = startPlayer(site, message => ipcRenderer.invoke("mining", message), { annotator, applyMark });
    ipcRenderer.on("toggle", toggle);
    ipcRenderer.on("pause", () => document.querySelector("video")?.pause());
    document.addEventListener("pause", event => { if (event.target === player()) reportProgress(); }, true);
    setInterval(() => { if (player()?.paused === false) reportProgress(); }, 5000);
  }, { once: true });
}
