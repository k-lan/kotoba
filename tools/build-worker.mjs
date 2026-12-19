import { build } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";

const bundle = { bundle:true, minify:true, target:"es2023", format:"esm", platform:"browser" };
const login = await build({...bundle, entryPoints:["worker/login.ts"], write:false});
const files = {
  "/login.js": login.outputFiles[0].text,
  "/login.html": readFileSync("worker/login.html","utf8"),
  "/index.html": readFileSync("dist/index.html","utf8")
    .replace('<html lang="en">','<html lang="en" data-study="cloud">')
    .replace('<button id="import">Import</button>', '<button id="import" hidden>Import</button><button id="logout">Sign out</button>'),
};
for (const name of readdirSync("dist/assets")) {
  if (/\.(js|css)$/.test(name)) files["/assets/"+name] = readFileSync("dist/assets/"+name, "utf8");
}
await build({...bundle,entryPoints:["worker/index.ts"],define:{FILES:JSON.stringify(files)},outfile:"dist-worker/index.mjs"});
