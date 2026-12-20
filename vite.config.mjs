import { dictionary } from "./tools/dictionary.mjs";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";

import { devStudy } from "./tools/dev/study.mjs";
import { miningServer } from "./tools/mining/server.mjs";

export default ({mode}) => mode === "release" ? {plugins:[cloudflare()],publicDir:".build/web"} : {
  root: "src",
  optimizeDeps: { exclude: ["@johnmorrisdotca/jisho"] },
  build: { reportCompressedSize:false, outDir:"../.build/web",emptyOutDir:true },
  plugins: [tailwindcss(), dictionary(), {name:"dev-study",apply:"serve",configureServer:devStudy},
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
