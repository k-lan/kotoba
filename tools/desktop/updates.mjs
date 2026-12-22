import { execFile, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const execute = promisify(execFile);
const environment = { ...process.env, CI: "true", GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -o BatchMode=yes" };

export function builtFrom(path) {
  if (!existsSync(path)) return;
  const { commit, clean, remote, files } = JSON.parse(readFileSync(path, "utf8"));
  if (clean && /^[0-9a-f]{40}$/.test(commit) && remote && files?.length) return { commit, remote, files };
}

export function desktopUpdates({ build, source, log, changed }) {
  const stop = new AbortController();
  let state = "none";
  let checking = false;
  let restarting = false;
  function become(next) {
    if (state === next) return;
    state = next;
    changed(state);
  }
  async function git(...args) {
    const { stdout } = await execute("git", args, {
      cwd: source, env: { ...environment, PATH: process.env.PATH }, signal: AbortSignal.any([stop.signal, AbortSignal.timeout(120000)]),
    });
    return stdout.trim();
  }
  async function copy() {
    if (existsSync(join(source, ".git"))) return;
    const fresh = source + ".new";
    rmSync(fresh, { recursive: true, force: true });
    mkdirSync(dirname(source), { recursive: true });
    await execute("git", ["clone", "--no-checkout", "--branch", "main", build.remote, fresh], {
      env: { ...environment, PATH: process.env.PATH }, signal: AbortSignal.any([stop.signal, AbortSignal.timeout(300000)]),
    });
    renameSync(fresh, source);
  }
  async function check() {
    if (!build || checking || !["none", "available"].includes(state)) return;
    checking = true;
    try {
      await copy();
      await git("fetch", "--quiet", "origin", "+refs/heads/main:refs/remotes/origin/main");
      await git("merge-base", "--is-ancestor", build.commit, "origin/main");
      const files = await git("diff", "--name-only", "--no-renames", build.commit, "origin/main", "--", ...build.files);
      if (["none", "available"].includes(state)) become(files ? "available" : "none");
    } catch (error) {
      if (!stop.signal.aborted) console.error(error);
    } finally {
      checking = false;
    }
  }
  function run(...args) {
    const output = openSync(log, "a", 0o600);
    const child = spawn("./run", args, {
      cwd: source, env: { ...environment, PATH: process.env.PATH }, detached: true, stdio: ["ignore", output, output],
    });
    closeSync(output);
    return child;
  }
  async function step(...args) {
    stop.signal.throwIfAborted();
    const child = run(...args);
    const end = () => {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch (error) {
        if (error.code !== "ESRCH") console.error(error);
      }
    };
    stop.signal.addEventListener("abort", end, { once: true });
    try {
      await new Promise((done, fail) => {
        child.once("error", fail);
        child.once("exit", code => code === 0 ? done() : fail(new Error("./run " + args.join(" ") + " ended with " + code)));
      });
    } finally {
      stop.signal.removeEventListener("abort", end);
    }
  }
  async function prepare() {
    if (state !== "available" && state !== "failed") return;
    become("preparing");
    try {
      rmSync(log, { force: true });
      await git("fetch", "--quiet", "origin", "+refs/heads/main:refs/remotes/origin/main");
      await git("checkout", "--quiet", "--force", "--detach", "origin/main");
      await step("install", "--frozen-lockfile");
      await step("desktop:package");
      become("ready");
    } catch (error) {
      if (stop.signal.aborted) return;
      console.error(error);
      become("failed");
    }
  }
  return {
    check, prepare,
    get state() { return state; },
    restart(quit) {
      if (state !== "ready") return;
      restarting = true;
      quit();
    },
    stay() { restarting = false; },
    close() {
      stop.abort();
      if (restarting) run("desktop:install", "--reopen").unref();
    },
  };
}
