import { createHash } from "node:crypto";

export function dictionaryVersion(names) {
  const data = names.filter(name => name.includes(".data-") && !interfaceFile(name)).sort();
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

export function interfaceFile(name) {
  return /^[\w-]+(?:(?:manifest\.data|\.es)-[\w-]+)?\.(?:js|css)$/.test(name);
}

export async function fetchInterface(session, dictionary) {
  try {
    const response = await session.fetch("https://fluffest.com/assets/desktop-v1.json", {
      credentials: "include", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4000),
    });
    if (!response.ok || !response.headers.get("Content-Type")?.startsWith("application/json")) return;
    const { files, dictionary: expected } = await response.json();
    if (expected !== dictionary || typeof files?.["/index.html"] !== "string") return;
    const entries = Object.entries(files);
    if (!entries.every(([path, content]) => typeof content === "string" &&
      (path === "/index.html" || (path.startsWith("/assets/") && interfaceFile(path.slice(8)))))) return;
    const html = files["/index.html"];
    const assets = Array.from(html.matchAll(/(?:href|src)="([^"]+)"/g), match => match[1]);
    if (!assets.some(path => path.endsWith(".js")) || !assets.some(path => path.endsWith(".css")) ||
        !assets.every(path => Object.hasOwn(files, path))) return;
    return new Map(entries);
  } catch {
    return;
  }
}
