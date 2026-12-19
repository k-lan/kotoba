import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { sourcePath, requireArchive } from "./sources.mjs";

const path = sourcePath("anki");
await requireArchive(path);
const hash = createHash("sha256");
for await (const chunk of createReadStream(path)) hash.update(chunk);
if (hash.digest("hex") !== "b6b3f5a1129e2ae70ddbcf084d815ce2a67073074c94ab3e8ec60f911f9a5eb4")
  throw new Error("This conversion is specific to the December 2026 baseline");
if (!existsSync("private/weights.json")) await import("./fit.mjs");
await import("./collection.mjs");
