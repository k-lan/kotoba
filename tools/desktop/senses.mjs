import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const limit = 50000;
const version = 1;
const hash = question => createHash("sha256").update(version + JSON.stringify(question)).digest("base64url").slice(0, 22);

export async function saveJson(path, data) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path + ".tmp", JSON.stringify(data), { mode: 0o600 });
  await rename(path + ".tmp", path);
}

async function load(path) {
  try {
    return new Map(Object.entries(JSON.parse(await readFile(path, "utf8"))));
  } catch (error) {
    if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
    return new Map();
  }
}

export function senseCache({ path, send, pause = 15000 }) {
  let saved;
  let writing = Promise.resolve();
  function save(cache) {
    writing = writing.then(async () => {
      while (cache.size > limit) cache.delete(cache.keys().next().value);
      await saveJson(path, Object.fromEntries(cache));
    }).catch(() => undefined);
    return writing;
  }
  async function ask(questions) {
    for (let left = 4; ; left--) {
      const response = await send(questions);
      if (response.status !== 429 || !left) return response;
      await wait(pause);
    }
  }
  return async questions => {
    if (!Array.isArray(questions)) return new Response(null, { status: 400 });
    const cache = await (saved ??= load(path));
    const keys = questions.map(hash);
    const missing = keys.flatMap((key, i) => cache.has(key) ? [] : [i]);
    if (missing.length) {
      const response = await ask(missing.map(i => questions[i]));
      if (!response.ok) return response;
      const answers = await response.json();
      if (!Array.isArray(answers) || answers.length !== missing.length) return new Response(null, { status: 502 });
      for (const [i, answer] of answers.entries()) cache.set(keys[missing[i]], answer);
      await save(cache);
    }
    return Response.json(keys.map(key => cache.get(key) ?? null));
  };
}
