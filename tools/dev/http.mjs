import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export async function answer(req, res, origin, handle, headers = {}) {
  const closed = new AbortController();
  res.once("close", () => closed.abort());
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : req;
  const response = await handle(new Request(origin + req.url, {
    method: req.method, headers: { ...req.headers, ...headers }, body, duplex: "half", signal: closed.signal,
  }));
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body) return res.end();
  await pipeline(Readable.fromWeb(new Response(response.body).body), res).catch(error => {
    if (error.code !== "ERR_STREAM_PREMATURE_CLOSE") throw error;
  });
}
