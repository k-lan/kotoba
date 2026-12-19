import {
  generateRegistrationOptions, generateAuthenticationOptions,
  verifyRegistrationResponse, verifyAuthenticationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from "@simplewebauthn/server";

const rpID = "fluffest.com";
export const origin = "https://" + rpID;
const sessionName = "__Host-kotoba";
const proofName = "__Host-proof";
const lifetime = 7 * 86400;

function token() {
  return crypto.randomUUID() + crypto.randomUUID();
}

async function hash(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
}

function cookie(name: string, value: string, age: number) {
  return name + "=" + value + "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=" + age;
}

function read(request: Request, name: string) {
  return request.headers.get("cookie")?.split(/; */).find(v => v.startsWith(name + "="))?.slice(name.length + 1);
}

type Owner = { credential: string; public_key: string; counter: number };
type Proof = { challenge: string; enrollment: string | null };

export async function session(request: Request, db: D1Database) {
  const value = read(request, sessionName);
  if (!value) return false;
  const digest = await hash(value);
  return !!await db.prepare("SELECT 1 FROM sessions JOIN owner USING(credential) WHERE owner.id=1 AND digest=? AND expires>?").bind(digest, Date.now()).first();
}

export async function logout(request: Request, db: D1Database) {
  const digest = await hash(read(request, sessionName) ?? "");
  await db.prepare("DELETE FROM sessions WHERE digest=?").bind(digest).run();
  return new Response(null, { status: 204, headers: { "Set-Cookie": cookie(sessionName, "", 0) } });
}

export async function authenticate(request: Request, db: D1Database) {
  const body = await request.json<{ check?: string; invite?: string; response?: RegistrationResponseJSON | AuthenticationResponseJSON }>();
  const owner = await db.prepare("SELECT * FROM owner WHERE id=1").first<Owner>();
  const now = Date.now();
  const denied = () => new Response(null, { status: 403 });
  if (!body.response) {
    const candidate = body.check ?? body.invite;
    const invite = candidate ? await hash(candidate) : null;
    if (invite) {
      if (owner || !await db.prepare("SELECT 1 FROM invitation WHERE digest=? AND expires>?").bind(invite, now).first())
        return denied();
    } else if (!owner) return denied();
    if (body.check !== undefined) return invite ? new Response(null, { status: 204 }) : denied();
    const options = invite
      ? await generateRegistrationOptions({
          rpID, rpName: rpID, userName: "Owner",
          authenticatorSelection: { residentKey: "required", userVerification: "required" },
        })
      : await generateAuthenticationOptions({ rpID, userVerification: "required" });
    const proof = token();
    await db.batch([
      db.prepare("DELETE FROM challenges WHERE expires<=?").bind(now),
      db.prepare("DELETE FROM sessions WHERE expires<=?").bind(now),
      db.prepare("INSERT INTO challenges VALUES(?,?,?,?)").bind(await hash(proof),options.challenge,invite,now+180000),
    ]);
    return Response.json(options, {headers: {"Set-Cookie": cookie(proofName,proof,180)}});
  }
  const key = await hash(read(request, proofName) ?? "");
  const proof = await db.prepare("DELETE FROM challenges WHERE key=? AND expires>? RETURNING challenge,enrollment")
    .bind(key, now).first<Proof>();
  if (!proof) return denied();
  const settings = { expectedChallenge: proof.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true };
  const response = body.response;
  if (proof.enrollment) {
    if (owner || !isRegistration(response)) return denied();
    const result = await verifyRegistrationResponse({ ...settings, response });
    if (!result.verified) return denied();
    const { credential } = result.registrationInfo;
    const [inserted] = await db.batch([
      db.prepare("INSERT OR IGNORE INTO owner SELECT 1,?,?,? FROM invitation WHERE digest=? AND expires>?")
        .bind(credential.id,btoa(String.fromCharCode(...credential.publicKey)),credential.counter,proof.enrollment,now),
      db.prepare("DELETE FROM invitation WHERE EXISTS(SELECT 1 FROM owner)"),
    ]);
    if (inserted?.meta.changes !== 1) return denied();
  } else {
    if (!owner || owner.credential !== response.id || isRegistration(response)) return denied();
    const result = await verifyAuthenticationResponse({
      ...settings, response,
      credential: {
        id: owner.credential, counter: owner.counter,
        publicKey: Uint8Array.from(atob(owner.public_key), c => c.charCodeAt(0)),
      },
    });
    if (!result.verified) return denied();
    await db.prepare("UPDATE owner SET counter=max(counter,?) WHERE id=1").bind(result.authenticationInfo.newCounter).run();
  }
  const value = token();
  await db.prepare("INSERT INTO sessions VALUES(?,?,?)").bind(await hash(value),response.id,now+lifetime*1000).run();
  return Response.json({ok:true}, {headers: {"Set-Cookie":cookie(sessionName,value,lifetime)}});
}

function isRegistration(value: RegistrationResponseJSON | AuthenticationResponseJSON): value is RegistrationResponseJSON {
  return "attestationObject" in value.response;
}
