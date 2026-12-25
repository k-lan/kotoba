import { readFile } from "node:fs/promises";
import { Resvg } from "@resvg/resvg-js";

const icons = {
  "favicon.ico": { source: "tools/icons/favicon.svg", size: 64 },
  "apple-touch-icon.png": { source: "tools/icons/phone.svg", size: 180 },
};

export async function renderIcon(source, size) {
  return new Resvg(await readFile(source), { fitTo: { mode: "width", value: size } }).render().asPng();
}

export function siteIcons() {
  return {
    name: "site-icons",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const icon = icons[req.url?.slice(1)];
        if (!icon) return next();
        res.setHeader("Content-Type", "image/png");
        res.end(await renderIcon(icon.source, icon.size));
      });
    },
    async generateBundle() {
      for (const [fileName, { source, size }] of Object.entries(icons))
        this.emitFile({ type: "asset", fileName, source: await renderIcon(source, size) });
    },
  };
}
