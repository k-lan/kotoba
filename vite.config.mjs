import { dictionary, dictionaryPieces } from "./tools/dictionary.mjs";
import tailwindcss from "@tailwindcss/vite";
import { miningServer } from "./tools/mining/server.mjs";

export default async ({mode, command}) => {
  if (mode === "release") {
    const { cloudflare } = await import("@cloudflare/vite-plugin");
    return {plugins:[cloudflare()],publicDir:".build/web"};
  }
  return {
    root: "src",
    define: { DICTIONARY_OFFLINE: JSON.stringify(command === "build") },
    optimizeDeps: { exclude: ["@johnmorrisdotca/jisho"] },
    build: { reportCompressedSize:false, outDir:"../.build/web",emptyOutDir:true },
    plugins: [tailwindcss(), dictionary(), dictionaryPieces(), {name:"dev-study",apply:"serve",async configureServer(server) {
      const { devStudy } = await import("./tools/dev/study.mjs");
      devStudy(server);
    }},
      {name:"local-mining",apply:"serve",configureServer:server => {
        server.middlewares.use("/__mining", miningServer(server.httpServer));
      }}],
    server: {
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
