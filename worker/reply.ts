export const mediaTypes = new Map([
  ["audio/mpeg", "mp3"], ["audio/webm", "webm"], ["audio/wav", "wav"], ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"],
]);

const textTypes = new Map([
  ["css", "text/css"], ["html", "text/html"], ["js", "text/javascript"], ["json", "application/json"], ["txt", "text/plain"],
]);

export const textType = (path: string) => textTypes.get(path.split(".").pop() ?? "") + "; charset=utf-8";

export const empty = (status: number) => new Response(null, { status });

export const oversized = (request: Request, limit: number) => Number(request.headers.get("Content-Length")) > limit;

export async function digest(value: string | ArrayBuffer) {
  const hash = await crypto.subtle.digest("SHA-256", typeof value === "string" ? new TextEncoder().encode(value) : value);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}
