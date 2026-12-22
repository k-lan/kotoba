import { test } from "node:test";
import assert from "node:assert/strict";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { studyFixture } from "../tools/dev/study.mjs";
import { sampleRows } from "../tools/dev/shared/database.mjs";
import { memoryD1 } from "../tools/dev/d1.mjs";
import { readdirSync, readFileSync } from "node:fs";
import worker from "../worker/index.ts";

const address = "https://branch-kotoba.example.workers.dev";
const issuer = "https://team.cloudflareaccess.com";

test("a preview opens only with a valid Access token for its application", async t => {
  const { DB, close } = studyFixture({ sample: true });
  t.after(close);
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  const jwk = { ...await exportJWK(publicKey), kid: "one", alg: "RS256", use: "sig" };
  t.mock.method(globalThis, "fetch", async url => {
    assert.equal(String(url), issuer + "/cdn-cgi/access/certs");
    return Response.json({ keys: [jwk] });
  });
  const sign = ({ from = issuer, audience = "app", expires = "1h", key = privateKey } = {}) =>
    new SignJWT({}).setProtectedHeader({ alg: "RS256", kid: "one" }).setIssuer(from).setAudience(audience)
      .setIssuedAt().setExpirationTime(expires).sign(key);
  const visit = (token, { path = "/api/home", method = "POST", origin = address, env = {}, headers = {} } = {}) =>
    worker.fetch(new Request(address + path, {
      method, headers: { origin, ...headers, ...token && { "Cf-Access-Jwt-Assertion": token } },
    }), { DB, ACCESS_TEAM: "team", ACCESS_AUD: "app", ...env });

  const valid = await sign();
  assert.equal((await visit(valid)).status, 200);
  assert.equal((await visit(valid, { origin: "https://example.org" })).status, 403);
  for (const env of [{ ACCESS_AUD: "" }, { ACCESS_TEAM: "" }]) assert.equal((await visit(valid, { env })).status, 403);
  for (const token of [
    undefined, "invalid", await sign({ from: "https://other.cloudflareaccess.com" }), await sign({ audience: "other" }),
    await sign({ expires: "-1h" }), await sign({ key: other.privateKey }),
  ]) {
    for (const path of ["/", "/desktop", "/login.js", "/assets/app.js"])
      assert.equal((await visit(token, { path, method: "GET" })).status, 403);
    for (const path of ["/auth", "/api/home"]) assert.equal((await visit(token, { path })).status, 403);
  }
});

test("production ignores Access tokens and preview addresses", async t => {
  const { DB, close } = studyFixture({ sample: true });
  t.after(close);
  const headers = { origin: address, "Cf-Access-Jwt-Assertion": "anything" };
  assert.equal((await worker.fetch(new Request(address + "/api/home", { method: "POST", headers }), { DB })).status, 404);
});

test("the preview sample deck loads into a migrated database without sign-in records", () => {
  const rows = sampleRows();
  const { sql } = memoryD1();
  for (const file of readdirSync("migrations").sort()) sql.exec(readFileSync("migrations/" + file, "utf8"));
  sql.exec(rows.join(";"));
  assert.equal(sql.prepare("SELECT count(*) n FROM cards").get().n, 5);
  for (const table of ["owner", "sessions"]) assert.equal(sql.prepare(`SELECT count(*) n FROM ${table}`).get().n, 0);
  sql.close();
});
