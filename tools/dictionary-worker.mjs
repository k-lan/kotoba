const prefix = "kotoba-dictionary-v1-";
const packs = PACKS;
const files = new Map(packs.flatMap(({ version, paths }) => paths.map(path => [path, prefix + version])));
const types = { js: "text/javascript", css: "text/css", json: "application/json", txt: "text/plain" };

async function notify(status) {
  for (const client of await self.clients.matchAll({ includeUncontrolled: true, type: "window" }))
    client.postMessage({ dictionary: status });
}

async function download({ version, paths }) {
  const cache = await caches.open(prefix + version);
  const saved = new Set((await cache.keys()).map(request => new URL(request.url).pathname));
  if (paths.every(path => saved.has(path))) return false;
  const response = await fetch("/assets/offline/" + version + ".bin", { cache: "no-store" });
  if (!response.ok) throw new Error("Dictionary download failed");
  const data = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).json();
  for (let i = 0; i < paths.length; i += 8) {
    await Promise.all(paths.slice(i, i + 8).map(path => {
      if (typeof data[path] !== "string") throw new Error("Missing dictionary asset");
      const type = types[path.split(".").pop()];
      return cache.put(path, new Response(data[path], {
        headers: { "Content-Type": type + "; charset=utf-8", "X-Content-Type-Options": "nosniff" },
      }));
    }));
  }
  return true;
}

let saving;
function prepare() {
  saving ??= (async () => {
    try {
      for (let i = 0; i < packs.length; i += 2) {
        const changed = await Promise.all(packs.slice(i, i + 2).map(download));
        if (changed.some(Boolean)) await notify(Math.min(99, Math.floor(100 * (i + 2) / packs.length)));
      }
    } catch (error) {
      await notify("error");
      throw error;
    } finally {
      saving = undefined;
    }
  })();
  return saving;
}

self.addEventListener("install", event => {
  event.waitUntil(prepare().then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    await notify("ready");
    const active = new Set(files.values());
    for (const key of await caches.keys())
      if (key.startsWith(prefix) && !active.has(key)) await caches.delete(key);
  })());
});

self.addEventListener("message", event => {
  if (event.data === "check-dictionary")
    event.waitUntil(prepare().then(() => notify("ready")));
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && ["/", "/words", "/review", "/mine"].includes(url.pathname)) {
    event.respondWith(fetch(request).catch(() => new Response(SHELL, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
      },
    })));
    return;
  }
  const cacheName = files.get(url.pathname);
  if (cacheName && !url.search)
    event.respondWith(caches.match(request, { cacheName }).catch(() => undefined).then(hit => hit ?? fetch(request)));
});
