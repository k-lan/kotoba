import { api, pagePaths } from "../src/contracts.ts";

const name = "__Host-preview";
const lifetime = 7 * 86400;
const encoder = new TextEncoder();

function secret(value: string) {
  return crypto.subtle.importKey("raw", encoder.encode(value), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function sign(value: string, text: string) {
  const bytes = await crypto.subtle.sign("HMAC", await secret(value), encoder.encode(text));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

async function verify(value: string, text: string, signature: string) {
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  const bytes = Uint8Array.from(signature.match(/../g) ?? [], pair => parseInt(pair, 16));
  return crypto.subtle.verify("HMAC", await secret(value), bytes, encoder.encode(text));
}

async function matches(key: string, candidate: string) {
  return !!candidate && verify(key, "key", await sign(candidate, "key"));
}

function cookie(value: string, age: number) {
  return name + "=" + value + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" + age;
}

export async function guardPreview(request: Request, key: string | undefined, page: () => Response) {
  if (!key || key.length < 32) return new Response(null, { status: 403 });
  const { origin, host, pathname } = new URL(request.url);
  const bearer = request.headers.get("Authorization");
  if (bearer !== null) {
    return await matches(key, bearer.replace(/^Bearer /, "")) ? undefined : new Response(null, { status: 401 });
  }
  const own = request.method === "POST" && request.headers.get("Origin") === origin;
  if (own && pathname === "/auth") {
    if (Number(request.headers.get("content-length")) > 4096) return new Response(null, { status: 413 });
    const candidate = (await request.formData()).get("key");
    if (typeof candidate !== "string" || !await matches(key, candidate.trim())) {
      const { body, headers } = page();
      return new Response(body, { status: 403, headers });
    }
    const expires = Date.now() + lifetime * 1000;
    const value = expires + "." + await sign(key, host + " " + expires);
    return new Response(null, { status: 303, headers: { Location: "/", "Set-Cookie": cookie(value, lifetime) } });
  }
  if (own && pathname === api.logout) return new Response(null, { status: 204, headers: { "Set-Cookie": cookie("", 0) } });
  const [expires = "", signature = ""] = request.headers.get("cookie")?.split(/; */)
    .find(v => v.startsWith(name + "="))?.slice(name.length + 1).split(".") ?? [];
  if (Number(expires) > Date.now() && await verify(key, host + " " + expires, signature)) return;
  return request.method === "GET" && (pathname === "/auth" || pagePaths.includes(pathname)) ? page() : new Response(null, { status: 401 });
}

export async function previewData(request: Request, db: D1Database, bucket: R2Bucket) {
  const { searchParams } = new URL(request.url);
  const key = searchParams.get("key");
  if (key === null) {
    const statements = await request.json<{ sql: string; args: unknown[] }[]>();
    return Response.json(await db.batch(statements.map(({ sql, args }) => db.prepare(sql).bind(...args))));
  }
  const action = searchParams.get("action");
  if (action === "put") await bucket.put(key, await request.arrayBuffer());
  else if (action === "delete") await bucket.delete(key);
  else {
    const range = { offset: Number(searchParams.get("offset")), length: Number(searchParams.get("length")) };
    const file = await bucket.get(key, { range });
    return new Response(file?.body ?? null, { status: file ? 200 : 404 });
  }
  return new Response(null, { status: 204 });
}
