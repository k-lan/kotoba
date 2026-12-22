import { execFileSync } from "node:child_process";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function sampleUpdate(dir, marker, wait = 0) {
  const remote = join(dir, "remote");
  const git = (...args) => execFileSync("git", ["-c", "user.name=Sample", "-c", "user.email=sample@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: remote, encoding: "utf8" }).trim();
  async function commit(files) {
    for (const [name, text] of Object.entries(files)) await writeFile(join(remote, name), text);
    git("add", ".");
    git("commit", "--quiet", "--message", "Sample");
    return git("rev-parse", "HEAD");
  }
  await mkdir(remote, { recursive: true });
  git("init", "--quiet", "--initial-branch=main");
  await writeFile(join(remote, "run"), `#!/bin/sh\nset -e\nsleep ${wait}\n[ ! -e broken ] || exit 1\necho "$@" >> "${marker}"\n`);
  await chmod(join(remote, "run"), 0o755);
  const first = await commit({ "main.mjs": "1", "web.tsx": "1" });
  return { commit, git, build: { commit: first, clean: true, remote, files: ["main.mjs"] } };
}
