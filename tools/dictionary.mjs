import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { headwords, notices } from "./headwords.mjs";
import { frequencyFile } from "./frequency.mjs";
import { cachedPages, dictionaryKey } from "./dictionary-cache.mjs";
import { readFileSync, readdirSync } from "node:fs";

function data(folder) {
  const path = "node_modules/@langle/" + folder;
  return Object.assign(Object.create(null), ...readdirSync(path)
    .filter(name => /^dict-\d+\.json$/.test(name))
    .map(name => JSON.parse(readFileSync(path + "/" + name, "utf8"))));
}

const endings = new Map(Array.from("うくぐすつぬぶむる", (ending, i) => [ending, "いきぎしちにびみり"[i]]));

export function politeStem(word, tags) {
  if (tags.includes("vk")) return word.endsWith("くる") ? word.slice(0,-2) + "き" : word.slice(0,-1);
  if (tags.includes("v5aru") || word === "ござる") return word.slice(0,-1) + "い";
  if (tags.some(t => t.startsWith("v1")) && word.endsWith("る")) return word.slice(0,-1);
  if (tags.some(t => t.startsWith("vs-")) && word.endsWith("する")) return word.slice(0,-2) + "し";
  if (tags.some(t => t.startsWith("v5")) && endings.has(word.at(-1))) return word.slice(0,-1) + endings.get(word.at(-1));
}

export function shards() {
  const entries = data("ja/entries");
  const english = data("ja-en");
  const stems = Object.create(null);
  const files = Array.from({length: 128}, () => Object.create(null));
  for (const [word, [variants, , readings, tags]] of Object.entries(entries)) {
    const gloss = english[word]?.[0]?.[1];
    if (!gloss || !readings[0]) continue;
    for (const name of [word, ...variants]) {
      if (!name || (name !== word && entries[name])) continue;
      const stem = politeStem(name, tags);
      if (stem && (name === word || !stems[stem])) stems[stem] = name;
      files[name.charCodeAt(0) % files.length][name] ??= [readings[0], gloss];
    }
  }
  const credits = ["ja", "ja-en"].map(name => readFileSync("node_modules/@langle/" + name + "/README.md","utf8")).join("\n");
  const pages = files.map(words => JSON.stringify({words, credits: "First readings and senses, regrouped by spelling. CC BY-SA 4.0.\n" + credits}));
  return { ...pages, verbs: JSON.stringify({ stems, credits: "Polite stems derived from Japanese entries. CC BY-SA 4.0.\n" + credits }) };
}

export function dictionary() {
  let files;
  let index;
  return {
    name: "mining-dictionary",
    configureServer(server) {
      server.middlewares.use("/assets/heads", async (req,res,next) => {
        if (req.url === "/credits.txt") {
          res.setHeader("Content-Type","text/plain; charset=utf-8");
          return res.end(notices());
        }
        const match = /^\/(initials|variants|\d{1,3})\.json$/.exec(req.url);
        if (!match || Number(match[1]) >= 256) return next();
        try {
          index ??= headwords();
          const data = await index;
          res.setHeader("Content-Type","application/json");
          res.end(data.get(Number.isNaN(Number(match[1])) ? match[1] : Number(match[1])) ?? '{"entries":[]}');
        } catch (error) { next(error); }
      });
      server.middlewares.use("/assets/dict", (req,res,next) => {
        const match = /^\/(verbs|\d+)\.json$/.exec(req.url);
        if (!match || Number(match[1]) >= 128) return next();
        files ??= shards();
        res.setHeader("Content-Type","application/json");
        res.end(files[match[1]]);
      });
    },
    async generateBundle() {
      const start = performance.now();
      const directory = process.env.KOTOBA_DICTIONARY_CACHE || ".build/dictionary";
      const { pages, hit } = await cachedPages(directory, dictionaryKey(), async () => {
        const results = new Map();
        for (const [key, json] of await headwords()) results.set("heads/" + key + ".json", json);
        for (const [key, json] of Object.entries(shards())) results.set("dict/" + key + ".json", json);
        return results;
      });
      console.log("Dictionary cache", hit ? "hit" : "miss", pages.size, "pages", Math.round(performance.now()-start) + "ms");
      for (const [name, source] of pages)
        this.emitFile({ type:"asset", fileName:"assets/" + name, source });
      this.emitFile({ type:"asset", fileName:"assets/frequency.json", source:frequencyFile(pages) });
      this.emitFile({ type:"asset", fileName:"assets/heads/credits.txt", source:notices() });
    },
  };
}

export function pieceFile(source, importer) {
  if (!importer?.includes("/@johnmorrisdotca/jisho/dist/data/") ||
      !importer.endsWith("manifest.data.js") || !/^\.\/[\w-]+\.data\.js$/.test(source)) return;
  const data = readFileSync(resolve(dirname(importer), source));
  const hash = createHash("sha256").update(data).digest("hex").slice(0,16);
  return { data, fileName: "assets/" + source.slice(2,-3) + "-" + hash + ".js" };
}

export function dictionaryPieces() {
  return {
    name: "dictionary-pieces",
    apply: "build",
    enforce: "pre",
    resolveId(source, importer) {
      const piece = pieceFile(source, importer);
      if (!piece) return;
      this.emitFile({ type:"asset", fileName:piece.fileName, source:piece.data });
      return { id:"/" + piece.fileName, external:"absolute" };
    },
  };
}
