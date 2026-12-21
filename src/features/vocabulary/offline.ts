declare const DICTIONARY_OFFLINE: boolean;

let offlineLaunch = document.documentElement.hasAttribute("data-offline");

export function watchConnection(change: () => void) {
  function reconnect() {
    offlineLaunch = false;
    change();
  }
  window.addEventListener("online", reconnect);
  window.addEventListener("offline", change);
  return () => {
    window.removeEventListener("online", reconnect);
    window.removeEventListener("offline", change);
  };
}

export const connected = () => !offlineLaunch && navigator.onLine;
export type Download = number | "ready" | "error";

export function prepareDictionary(update: (status: Download) => void) {
  if (!DICTIONARY_OFFLINE || window.kotoba || !("serviceWorker" in navigator)) return;
  const workers = navigator.serviceWorker;
  let active = true;
  function message(event: MessageEvent<{ dictionary?: Download }>) {
    const status = event.data?.dictionary;
    if (status === "error" || status === "ready" || typeof status === "number") update(status);
  }
  workers.addEventListener("message", message);
  if (connected()) {
    workers.register("/dictionary-sw.js", { updateViaCache: "none" }).then(registration => {
      if (!active) return;
      if (registration.installing) update(0);
      else registration.active?.postMessage("check-dictionary");
    }).catch(() => { if (active) update("error"); });
  }
  return () => {
    active = false;
    workers.removeEventListener("message", message);
  };
}
