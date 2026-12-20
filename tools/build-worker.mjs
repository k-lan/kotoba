import { build } from "esbuild";
import { readFileSync } from "node:fs";

const bundle = { bundle:true, minify:true, target:"es2023", format:"esm", platform:"browser" };
const login = await build({...bundle, entryPoints:["worker/login.ts"], write:false});
const files = {
  "/login.js": login.outputFiles[0].text,
  "/login.html": readFileSync("worker/login.html","utf8"),
  "/index.html": readFileSync("dist/index.html","utf8"),
};
await build({...bundle,entryPoints:["worker/index.ts"],define:{FILES:JSON.stringify(files)},outfile:"dist-worker/index.mjs"});
