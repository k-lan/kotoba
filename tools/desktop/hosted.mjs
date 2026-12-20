import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";

const origin = "https://fluffest.com";
const routes = new Set([
  "/api/home", "/api/today", "/api/stats", "/api/rate", "/api/undo", "/api/edit",
  "/api/words", "/api/word", "/api/dictionary", "/api/profile", "/api/progress", "/api/events",
  "/api/create", "/api/create/undo", "/api/media", "/logout",
]);

function post(session, path, type, body, signal) {
  const headers = new Headers({ Origin: origin });
  if (type) headers.set("Content-Type", type);
  return session.fetch(origin + path, {
    method: "POST", headers, body, signal, redirect: "error", credentials: "include", cache: "no-store",
  });
}

export function hostedLibrary(session, signIn, signedOut) {
  let generation = 0;
  let pending;
  function connect() {
    pending ??= signIn().then(() => { generation++; }).finally(() => { pending = undefined; });
    return pending;
  }
  return async request => {
    const { pathname, search } = new URL(request.url);
    if (request.method !== "POST" || !routes.has(pathname)) return new Response(null, { status: 404 });
    const body = request.body ? await request.arrayBuffer() : null;
    const send = () => post(session, pathname + search, request.headers.get("Content-Type"), body, request.signal);
    const current = generation;
    if (pending) await pending;
    request.signal.throwIfAborted();
    let response = await send();
    if (pathname === "/logout" && (response.ok || response.status === 401)) {
      await session.clearStorageData({ storages: ["cookies"] });
      signedOut();
      return new Response(null, { status: 204 });
    }
    if (response.status === 401) {
      if (current === generation) await connect();
      request.signal.throwIfAborted();
      response = await send();
      if (response.status === 401) return new Response(null, { status: 502 });
    }
    const headers = new Headers({ "Cache-Control": "no-store" });
    const type = response.headers.get("Content-Type");
    if (type) headers.set("Content-Type", type);
    return new Response(response.body, { status: response.status, headers });
  };
}

const callback = `<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="color-scheme" content="dark"><title>復習</title>
<body style="display:grid;place-content:center;height:95vh;font:16px system-ui">
<p>ログインしています…</p>
<script>
const path = location.pathname;
const data = location.hash.slice(1);
history.replaceState(null, "", "/");
fetch("/finish" + path, {method:"POST",body:decodeURIComponent(data),redirect:"error"})
  .then(r => r.ok).catch(() => false).then(ok => {
    document.querySelector("p").textContent = ok ? "ログインしました。このタブを閉じてください。" : "アプリからもう一度お試しください。";
  });
</script>`;

export async function browserLogin(session, open, signal) {
  const auth = body => post(session, "/auth", "application/json", JSON.stringify(body), signal);
  const options = await auth({});
  if (!options.ok) throw new Error("Login unavailable");
  const { challenge } = await options.json();
  if (!/^[\w-]{43}$/.test(challenge)) throw new Error("Invalid challenge");
  const state = randomUUID();
  const result = Promise.withResolvers();
  let used = false;
  const server = createServer((req, res) => {
    const host = "127.0.0.1:" + server.address()?.port;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
    if (req.headers.host === host && !used) {
      if (req.method === "GET" && req.url === "/" + state) {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(callback);
        return;
      }
      if (req.method === "POST" && req.url === "/finish/" + state && req.headers.origin === "http://" + host &&
        Number(req.headers["content-length"]) <= 32768 && !req.headers["transfer-encoding"]) {
        used = true;
        let body = "";
        req.setEncoding("utf8").on("data", part => { body += part; });
        req.on("end", async () => {
          try {
            const reply = await auth({ response: JSON.parse(body) });
            if (!reply.ok) throw new Error("Authentication rejected");
            await session.cookies.flushStore();
            res.writeHead(204).end();
            result.resolve();
          } catch (error) {
            res.writeHead(403).end();
            result.reject(error);
          }
        });
        return;
      }
    }
    res.writeHead(404).end();
  });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening", { signal });
    signal.throwIfAborted();
    const url = origin + "/desktop#" + server.address().port + "." + state + "." + challenge;
    await Promise.race([
      Promise.all([open(url), result.promise]),
      once(signal, "abort").then(() => { throw signal.reason; }),
    ]);
  } finally {
    server.close();
    if (signal.aborted) server.closeAllConnections();
  }
}
