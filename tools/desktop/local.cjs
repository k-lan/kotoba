const { contextBridge, ipcRenderer, webUtils } = require("electron");

let prompt;
let required = false;
ipcRenderer.on("sign-in", () => {
  required = true;
  prompt?.();
});

contextBridge.exposeInMainWorld("kotoba", {
  onLogin(listener) {
    prompt = listener;
    if (required) listener();
    return () => { prompt = undefined; };
  },
  async login() {
    const ok = await ipcRenderer.invoke("login");
    if (ok) required = false;
    return ok;
  },
  netflix: process.argv.includes("--netflix"),
  open: file => ipcRenderer.invoke("movie", webUtils.getPathForFile(file)),
  navigate: (action, value) => ipcRenderer.send("navigate", action, value),
  updates: {
    prepare: () => ipcRenderer.send("update", "prepare"),
    restart: () => ipcRenderer.send("update", "restart"),
    listen(listener) {
      const update = (_, state) => listener(state);
      ipcRenderer.on("update", update);
      ipcRenderer.send("update", "state");
      return () => ipcRenderer.removeListener("update", update);
    },
  },
  listen(listener) {
    const update = (_, value) => listener(value);
    ipcRenderer.on("browser", update);
    ipcRenderer.send("navigate", "state");
    return () => ipcRenderer.removeListener("browser", update);
  },
});
ipcRenderer.on("created", () => window.dispatchEvent(new Event("kotoba-card-created")));
ipcRenderer.on("tab", (_, to) => window.dispatchEvent(new CustomEvent("kotoba-tab", { detail: to })));
ipcRenderer.on("dictionary", (_, term) => window.dispatchEvent(new CustomEvent("kotoba-dictionary", { detail: term })));
ipcRenderer.on("marked", () => window.dispatchEvent(new Event("kotoba-word-marked")));
