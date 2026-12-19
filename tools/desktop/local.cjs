const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("kotoba", {
  open: file => ipcRenderer.invoke("movie", webUtils.getPathForFile(file)),
  navigate: (action, value) => ipcRenderer.send("navigate", action, value),
  listen(listener) {
    const update = (_, value) => listener(value);
    ipcRenderer.on("browser", update);
    return () => ipcRenderer.removeListener("browser", update);
  },
});
ipcRenderer.on("created", () => window.dispatchEvent(new Event("kotoba-card-created")));
ipcRenderer.on("vocabulary", () => window.dispatchEvent(new Event("kotoba-vocabulary")));
