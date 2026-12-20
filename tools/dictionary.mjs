import { headwords, notices } from "./headwords.mjs";
import { readFileSync, readdirSync } from "node:fs";

function data(folder) {
  const path = "node_modules/@langle/" + folder;
  return Object.assign(Object.create(null), ...readdirSync(path)
    .filter(name => /^dict-\d+\.json$/.test(name))
    .map(name => JSON.parse(readFileSync(path + "/" + name, "utf8"))));
}

export function shards() {
  const entries = data("ja/entries");
  const english = data("ja-en");
  const files = Array.from({length: 128}, () => Object.create(null));
  for (const [word, [variants, , readings]] of Object.entries(entries)) {
    const gloss = english[word]?.[0]?.[1];
    if (!gloss || !readings[0]) continue;
    for (const name of [word, ...variants]) {
      if (!name || (name !== word && entries[name])) continue;
      files[name.charCodeAt(0) % files.length][name] ??= [readings[0], gloss];
    }
  }
  const credits = ["ja", "ja-en"].map(name => readFileSync("node_modules/@langle/" + name + "/README.md","utf8")).join("\n");
  return files.map(words => JSON.stringify({words, credits: "First readings and senses, regrouped by spelling. CC BY-SA 4.0.\n" + credits}));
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
        const match = /^\/(initials|\d{1,3})\.json$/.exec(req.url);
        if (!match || Number(match[1]) >= 256) return next();
        try {
          index ??= headwords();
          const data = await index;
          res.setHeader("Content-Type","application/json");
          res.end(data.get(match[1] === "initials" ? "initials" : Number(match[1])) ?? '{"entries":[]}');
        } catch (error) { next(error); }
      });
      server.middlewares.use("/assets/dict", (req,res,next) => {
        const match = /^\/(\d+)\.json$/.exec(req.url);
        if (!match || Number(match[1]) >= 128) return next();
        files ??= shards();
        res.setHeader("Content-Type","application/json");
        res.end(files[Number(match[1])]);
      });
    },
    async generateBundle() {
      const data = await headwords();
      for (const [key, source] of data)
        this.emitFile({ type:"asset", fileName:"assets/heads/" + key + ".json", source });
      this.emitFile({ type:"asset", fileName:"assets/heads/credits.txt", source:notices() });
      shards().forEach((source, n) => this.emitFile({ type:"asset", fileName:"assets/dict/" + n + ".json", source }));
    },
  };
}
