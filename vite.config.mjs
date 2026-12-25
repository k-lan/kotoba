import { renderIcon, siteIcons } from "./tools/icons.mjs";
import { dictionary, dictionaryPieces } from "./tools/dictionary.mjs";
import { pairClips } from "./tools/pair-clips.mjs";
import { recoverableImports } from "./tools/imports.mjs";
import tailwindcss from "@tailwindcss/vite";

export default async ({mode, command}) => {
  if (!process.version.startsWith("v24.")) throw new Error("Node 24 is required. Use ./run " + (command === "build" ? "build" : "dev"));
  if (mode === "release") {
    const { cloudflare } = await import("@cloudflare/vite-plugin");
    return {plugins:[cloudflare()],publicDir:".build/web"};
  }
  const icon = await renderIcon("tools/desktop/icon.svg", 128);
  return {
    root: "src",
    define: {
      DICTIONARY_OFFLINE: JSON.stringify(command === "build"),
      REVIEW_ICON: JSON.stringify(icon.toString("base64")),
    },
    optimizeDeps: { exclude: ["@johnmorrisdotca/jisho"] },
    build: { modulePreload:false, reportCompressedSize:false, outDir:"../.build/web",emptyOutDir:true },
    plugins: [tailwindcss(), siteIcons(), dictionary(), dictionaryPieces(), pairClips(), recoverableImports(), {name:"dev-study",apply:"serve",async configureServer(server) {
      const { devStudy } = await import("./tools/dev/study.mjs");
      await devStudy(server);
    }}],
    server: {
      host: "127.0.0.1",
      port: Number(process.env.PORT) || 5173,
      fs: {
        deny: [
          ".env",
          ".env.*",
          "*.{crt,pem}",
          "**/.git/**",
          "**/private/**",
          "**/imports/**",
          "**/.dev.vars*",
        ],
      },
    },
  };
};
