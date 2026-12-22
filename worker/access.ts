import { createRemoteJWKSet, jwtVerify } from "jose";

export interface AccessSettings {
  ACCESS_TEAM?: string;
  ACCESS_AUD?: string;
}

const keys = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export async function admitted(request: Request, { ACCESS_TEAM: team, ACCESS_AUD: audience }: AccessSettings) {
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!team || !audience || !token) return false;
  const issuer = "https://" + team + ".cloudflareaccess.com";
  const known = keys.get(team) ?? createRemoteJWKSet(new URL(issuer + "/cdn-cgi/access/certs"));
  keys.set(team, known);
  try {
    await jwtVerify(token, known, { issuer, audience, algorithms: ["RS256"] });
    return true;
  } catch {
    return false;
  }
}
