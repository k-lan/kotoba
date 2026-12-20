import { dictionary } from "./tools/dictionary.mjs";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";

import { localStudy } from "./tools/local-study.mjs";
import { miningServer } from "./tools/mining/server.mjs";

export default ({mode}) => mode === "release" ? {plugins:[cloudflare()],publicDir:"dist"} : {
  root: "src",
  optimizeDeps: { exclude: ["@johnmorrisdotca/jisho"] },
  build: { reportCompressedSize:false, outDir:"../dist",emptyOutDir:true },
  plugins: [tailwindcss(), dictionary(), {name:"local-study",apply:"serve",configureServer:localStudy},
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
