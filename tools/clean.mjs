import { lstat, rm, rmdir } from "node:fs/promises";

for (const [root, outputs] of [[".build", ["web", "worker", "desktop", "dictionary", "control"]], [".cloudflare", ["output", "types"]]]) {
  const base = new URL("../" + root + "/", import.meta.url);
  const dir = await lstat(new URL("../" + root, import.meta.url)).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!dir?.isDirectory()) continue;
  for (const name of outputs) await rm(new URL(name, base), { recursive: true, force: true });
  await rmdir(base).catch(error => {
    if (error.code !== "ENOTEMPTY") throw error;
  });
}
