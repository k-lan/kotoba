const electron = require("electron");
const Module = require("node:module");
const { appendFileSync } = require("node:fs");
const { join } = require("node:path");

const { app, session } = electron;
const { library, path, live, hidden, site, phone, size, errors } = JSON.parse(process.env.KOTOBA_DEV);
const [width, height] = size?.split("x").map(Number) ?? [];
const bounds = size && { width, height };
let { BrowserWindow } = electron;
let window;

function redirect(partition, prefix) {
  session.fromPartition(partition).protocol.handle("https", async request => {
    const { pathname, search } = new URL(request.url);
    const body = request.body ? await request.arrayBuffer() : undefined;
    return fetch(library + prefix + pathname + search, { method: request.method, headers: request.headers, body });
  });
}

function hide() {
  app.commandLine.appendSwitch("disable-renderer-backgrounding");
  app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
  app.commandLine.appendSwitch("mute-audio");
  if (process.platform !== "darwin") return;
  app.setActivationPolicy("accessory");
  BrowserWindow = class extends BrowserWindow {
    constructor(options) {
      super({ ...options, ...bounds, show: false, focusable: false, opacity: 0, skipTaskbar: true });
      this.setIgnoreMouseEvents(true);
      this.setHiddenInMissionControl(true);
      super.showInactive();
    }
    show() {}
    focus() {}
  };
  app.on("web-contents-created", (_, contents) => { contents.focus = () => {}; });
  const quiet = new Proxy(electron, { get: (target, key) => key === "BrowserWindow" ? BrowserWindow : target[key] });
  const load = Module._load;
  Module._load = (name, ...rest) => name === "electron" ? quiet : load(name, ...rest);
}

function record(text) {
  appendFileSync(errors, JSON.stringify(text) + "\n");
}

app.on("web-contents-created", (_, contents) => {
  contents.on("console-message", ({ level, message, sourceId }) => {
    const item = message.startsWith("kotoba-menu:") && message.slice(12);
    if (item) electron.Menu.getApplicationMenu().items.flatMap(({ submenu }) => submenu?.items ?? [])
      .find(({ label, accelerator }) => item === label || item === accelerator)?.click();
    if (level !== "error" || !sourceId || sourceId.endsWith("/api/word-senses")) return;
    if (!/Error: Transition was (skipped|aborted)/.test(message)) record(message + " " + sourceId);
  });
  contents.on("render-process-gone", (_event, { reason }) => {
    if (reason !== "killed") record("Page process ended: " + reason);
  });
});
if (hidden) hide();
app.whenReady().then(() => {
  redirect("persist:study", "");
  if (!live) {
    redirect("persist:youtube", "/youtube");
    const online = globalThis.fetch;
    globalThis.fetch = (url, options) => online(String(url).startsWith("https://sample.nflxvideo.net/") ? library + "/netflix.xml" : url, options);
  }
  if (!site) return;
  window = new BrowserWindow(bounds ?? (phone ? { width: 390, height: 844 } : { width: 1230, height: 810 }));
  void window.loadURL(site);
});
if (!site) {
  require(join(process.cwd(), ".build/desktop/stage/main.cjs"));
  if (!live) process.env.PATH = path + process.env.PATH;
}
