import { cloudflare } from "@cloudflare/vite-plugin";

export default {
  root: import.meta.dirname,
  plugins: [cloudflare({ types: { generate: false } })],
  server: { host: "127.0.0.1", port: 8788, strictPort: true, cors: false },
};
