import { offlineWorker } from "./offline-packs.mjs";
import { build } from "esbuild";
import { dictionaryVersion, interfaceFile } from "./desktop/interface.mjs";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const bundle = { bundle:true, minify:true, target:"es2023", format:"esm", platform:"browser" };
const login = await build({...bundle, entryPoints:["worker/login.ts"], write:false});
const files = {
  "/login.js": login.outputFiles[0].text,
  "/login.html": readFileSync("worker/login.html","utf8"),
  "/preview.html": readFileSync("worker/preview.html","utf8"),
  "/index.html": readFileSync(".build/web/index.html","utf8"),
};
files["/dictionary-sw.js"] = await offlineWorker(".build/web/assets", files["/index.html"]);
await build({...bundle,entryPoints:["worker/entry.ts"],external:["cloudflare:workers"],define:{FILES:JSON.stringify(files)},outfile:".build/worker/index.mjs"});

const assets = ".build/web/assets/";
const names = readdirSync(assets);
const ui = { "/index.html": files["/index.html"] };
for (const name of names) {
  if (interfaceFile(name)) ui["/assets/" + name] = readFileSync(assets + name, "utf8");
  else if (/\.(js|css)$/.test(name) && !name.includes(".data-")) throw new Error("Unexpected interface file " + name);
}
writeFileSync(assets + "desktop-v1.json", JSON.stringify({ dictionary: dictionaryVersion(names), files: ui }));
