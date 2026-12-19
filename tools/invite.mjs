import { createHash, randomBytes } from "node:crypto";
import { client } from "./stage.mjs";

const query = await client()();
const secret = randomBytes(32).toString("hex");
const digest = createHash("sha256").update(secret).digest("hex");
const expires = Date.now() + 86400000;
const rows = await query("INSERT OR REPLACE INTO invitation SELECT 1,?,? WHERE NOT EXISTS (SELECT 1 FROM owner) RETURNING id", [digest, String(expires)]);
if (!rows.length) throw new Error("Owner already enrolled");
console.log("https://fluffest.com/#" + secret);
