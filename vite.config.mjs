import { dictionary, dictionaryPieces } from "./tools/dictionary.mjs";
import tailwindcss from "@tailwindcss/vite";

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
