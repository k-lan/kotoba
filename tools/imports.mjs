const ready = `const __ready=async paths=>{await Promise.all(paths.map(async path=>{for(let left=1;;left--){try{const file=await fetch(path);if(!file.ok)throw new Error("HTTP "+file.status);return await file.arrayBuffer()}catch(error){if(!left)throw new Error("Failed to fetch "+path,{cause:error});await new Promise(done=>setTimeout(done,300))}}}))};`;

function needed(file, bundle, found = new Set()) {
  if (found.has(file)) return found;
  found.add(file);
  for (const next of bundle[file]?.imports ?? []) if (bundle[next]) needed(next, bundle, found);
  return found;
}

export function guardImports(code, bundle, loaded) {
  let guarded = false;
  const result = code.replace(/\bimport\("(?:\.\/|\/assets\/)([\w.-]+\.js)"\)/g, (call, name) => {
    guarded = true;
    const paths = [...needed("assets/" + name, bundle)].filter(file => !loaded.has(file)).map(file => "/" + file);
    return "__ready(" + JSON.stringify(paths) + ").then(()=>" + call + ")";
  });
  return guarded ? ready + result : code;
}

export function recoverableImports() {
  return {
    name: "recoverable-imports",
    apply: "build",
    augmentChunkHash: () => ready,
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const loaded = new Set();
        const chunks = Object.values(bundle).filter(item => item.type === "chunk");
        for (const chunk of chunks) if (chunk.isEntry) needed(chunk.fileName, bundle, loaded);
        for (const chunk of chunks) chunk.code = guardImports(chunk.code, bundle, loaded);
      },
    },
  };
}
