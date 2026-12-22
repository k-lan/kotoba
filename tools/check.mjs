import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";

const web = process.argv.includes("--web");
const start = performance.now();
const binary = name => resolve("node_modules/.bin", name);

function run(label, file, ...args) {
  const began = performance.now();
  return new Promise((done, fail) => {
    const child = spawn(file, args, { stdio: "inherit" });
    child.once("error", fail);
    child.once("exit", (code, signal) => {
      if (code !== 0) return fail(new Error(label + " failed (" + (signal ?? code) + ")"));
      console.log(label, Math.round(performance.now() - began) + "ms");
      done();
    });
  });
}

async function build() {
  await run("Web", binary("vite"), "build", "--logLevel", "error");
  await run("Worker", process.execPath, "tools/build-worker.mjs");
  async function cloudflare() {
    if (!web) await run("Previews", process.execPath, "tools/previews.mjs");
    await run("Cloudflare", binary("cf"), "build", "--mode", "release");
  }
  await Promise.all([
    cloudflare(),
    !web && run("Desktop", process.execPath, "tools/desktop/build.mjs"),
  ]);
}

const tests = readdirSync("tests").filter(name => name.endsWith(".test.mjs")).map(name => "tests/" + name);
await Promise.all([
  run("Rules", process.execPath, "tools/rules.mjs"),
  run("Tests", process.execPath, "--test", ...tests),
  run("Types", binary("tsc"), "--noEmit"),
  run("Worker types", binary("tsc"), "-p", "worker"),
  run("Login types", binary("tsc"), "-p", "worker/login.json"),
  build(),
]);
if (!web) await run("Dry run", binary("cf"), "deploy", "--prebuilt", "--dry-run");
console.log("Verified in", Math.round(performance.now() - start) + "ms");
