import electron, { app, BrowserWindow, Menu, WebContentsView, protocol, session, ipcMain, shell } from "electron";
import { join, delimiter } from "node:path";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { desktopMedia } from "./media.mjs";
import { browserLogin, hostedLibrary } from "./hosted.mjs";
import { dictionaryVersion, fetchInterface } from "./interface.mjs";
import { watchProgress } from "./progress.mjs";
import { desktopService } from "./service.mjs";
import { builtFrom, desktopUpdates } from "./updates.mjs";
import { accountOrigin, allowedPage, destination, libraryOrigin, netflixOrigin, playerPage, trusted, youtubeOrigin, youtubePage } from "./policy.mjs";

if (!app.commandLine.hasSwitch("user-data-dir")) {
  const library = join(app.getPath("appData"), "Kotoba");
  app.setPath("userData", library);
  app.setPath("sessionData", library);
}

process.env.PATH = ["/opt/homebrew/bin", "/usr/local/bin", join(homedir(), ".local/bin"), process.env.PATH].join(delimiter);
protocol.registerSchemesAsPrivileged([{
  scheme: "kotoba", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
}]);

function restrict(contents, allowed) {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  function guard(event) {
    if (event.isMainFrame !== false && !allowed(event.url)) event.preventDefault();
  }
  contents.on("will-navigate", guard);
  contents.on("will-redirect", guard);
  contents.on("will-attach-webview", event => event.preventDefault());
}

async function start() {
  mkdirSync(app.getPath("userData"), { recursive: true });
  const temp = mkdtempSync(join(app.getPath("temp"), "kotoba-"));
  const media = desktopMedia(temp);
  const settings = { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true };
  const win = new BrowserWindow({
    title: "復習", width: 1230, height: 810, minWidth: 780, minHeight: 560,
    backgroundColor: "#000000", titleBarStyle: "hiddenInset", trafficLightPosition: { x: 18, y: 27 },
    webPreferences: { ...settings, preload: join(__dirname, "local.cjs"), additionalArguments: electron.components ? ["--netflix"] : [] },
  });
  const local = win.webContents;
  const study = session.fromPartition("persist:study");
  let login;
  let attempt;
  function signIn() {
    navigate("study");
    login = Promise.withResolvers();
    local.send("sign-in");
    return login.promise;
  }
  function signedOut() {
    navigate("study");
    browser?.webContents.close();
    browser = undefined;
  }
  const ui = new Map();
  const dictionary = dictionaryVersion(readdirSync(join(__dirname, "ui/assets")));
  async function loadInterface() {
    if (!app.isPackaged) return false;
    const files = await fetchInterface(study, dictionary);
    const index = files?.get("/index.html") ?? readFileSync(join(__dirname, "ui/index.html"), "utf8");
    const version = index.match(/src="\/assets\/index-([\w-]+)\.js"/)?.[1] ?? "";
    app.setAboutPanelOptions({ version: (files ? "fluffest.com" : "同梱版") + " " + version });
    if (!files) return false;
    for (const [path, value] of files) ui.set(path, value);
    return true;
  }
  const service = desktopService({
    ui,
    speech: {
      cache: join(app.getPath("userData"), "subtitles"),
      log(id, stage, error) {
        const line = [new Date().toISOString(), id, stage, String(error).slice(0, 300)].join(" | ").replace(/\s+/g, " ") + "\n";
        const path = join(app.getPath("userData"), "subtitles.log");
        try {
          if (statSync(path, { throwIfNoEntry: false })?.size > 262144) renameSync(path, path + ".old");
          appendFileSync(path, line, { mode: 0o600 });
        } catch (failure) {
          console.error(failure);
        }
      },
    },
    captions: join(app.getPath("userData"), "captions"),
    senses: join(app.getPath("userData"), "word-senses.json"),
    root: __dirname, api: hostedLibrary(study, signIn, signedOut), temp, media, 
    notify(event = "created", value) {
      if (event === "dictionary") navigate("study");
      local.send(event, value);
    },
  });
  const updates = desktopUpdates({
    build: builtFrom(join(__dirname, "build.json")), source: join(app.getPath("userData"), "source"),
    log: join(app.getPath("userData"), "update.log"), changed: state => { if (!local.isDestroyed()) local.send("update", state); },
  });
  let checked = 0;
  function checkUpdates() {
    if (Date.now() - checked < 60000) return;
    checked = Date.now();
    void updates.check();
  }
  const checks = setInterval(checkUpdates, 900000);
  app.once("will-quit", () => {
    clearInterval(checks);
    updates.close();
    service.subtitles.cancel();
    attempt?.abort();
    rmSync(temp, { recursive: true, force: true });
  });
  restrict(local, trusted);
  session.defaultSession.protocol.handle("kotoba", request =>
    service.handle(request).catch(() => new Response("処理できませんでした。", { status: 400 })));
  const remote = session.fromPartition("persist:youtube");
  for (const partition of [session.defaultSession, study, remote]) {
    const allowed = partition === remote ? ["fullscreen", "mediaKeySystem"] : ["fullscreen"];
    partition.setPermissionRequestHandler((_, permission, callback) => callback(allowed.includes(permission)));
    partition.setPermissionCheckHandler((_, permission) => allowed.includes(permission));
    partition.on("will-download", event => event.preventDefault());
  }
  const progress = watchProgress(join(app.getPath("userData"), "watching.json"));
  let browser;
  let visible = false;
  function update() {
    if (local.isDestroyed()) return;
    const page = browser?.webContents;
    const url = page?.getURL() ?? "";
    service.subtitles.leave(youtubePage(url) ? new URL(url).searchParams.get("v") : null);
    local.send("browser", {
      visible, progress: progress.current, account: accountOrigin(url), url: playerPage(url) ? url : "",
      back: page?.navigationHistory.canGoBack() ?? false,
      forward: page?.navigationHistory.canGoForward() ?? false, loading: page?.isLoading() ?? false,
    });
  }
  function resize() {
    if (!browser) return;
    const [width, height] = win.getContentSize();
    const top = 68;
    browser.setBounds({ x: 0, y: top, width, height: height - top });
  }
  function createBrowser() {
    const view = new WebContentsView({
      webPreferences: { ...settings, session: remote, preload: join(__dirname, "youtube.cjs") },
    });
    view.setBackgroundColor("#000000");
    win.contentView.addChildView(view);
    const page = view.webContents;
    restrict(page, allowedPage);
    for (const name of ["did-start-loading", "did-stop-loading", "did-navigate-in-page", "did-navigate"])
      page.on(name, update);
    page.on("media-started-playing", () => {
      if (!visible) page.send("pause");
    });
    page.on("dom-ready", () => {
      if (playerPage(page.getURL())) void page.insertCSS(readFileSync(join(__dirname, "player.css"), "utf8"));
    });
    return view;
  }

  async function load(page, url) {
    try {
      if (playerPage(url)?.site === "netflix") await electron.components?.whenReady();
      await page.loadURL(url);
    } catch {
      update();
    }
  }

  function navigate(action, value) {
    if (action === "state") return update();
    if (login) return;
    if (action === "external") {
      void shell.openExternal(youtubeOrigin);
      return;
    }
    if (action === "study") {
      visible = false;
      browser?.webContents.send("pause");
      browser?.setVisible(false);
      local.focus();
    } else {
      browser ??= createBrowser();
      const page = browser.webContents;
      visible = true;
      browser.setVisible(true);
      resize();
      const home = { youtube: youtubeOrigin, netflix: netflixOrigin }[action];
      const link = action === "resume" ? progress.link(page.getURL()) : home && playerPage(page.getURL())?.site !== action && home;
      if (link) void load(page, link);
      else if (action === "open" || !page.getURL()) void load(page, destination(value ?? ""));
      else if (action === "back" && page.navigationHistory.canGoBack()) page.navigationHistory.goBack();
      else if (action === "forward" && page.navigationHistory.canGoForward()) page.navigationHistory.goForward();
      else if (action === "reload") page.reload();
      else if (action === "toggle" && playerPage(page.getURL())) page.send("toggle");
      page.focus();
    }
    update();
  }
  function isLocal(event) {
    return event.sender === local && event.senderFrame === local.mainFrame && trusted(event.senderFrame.url);
  }
  ipcMain.handle("login", async event => {
    if (!isLocal(event) || !login) return false;
    attempt?.abort();
    const controller = new AbortController();
    attempt = controller;
    try {
      await browserLogin(study, url => shell.openExternal(url), AbortSignal.any([controller.signal, AbortSignal.timeout(180000)]));
      if (attempt !== controller || controller.signal.aborted) return false;
      attempt = undefined;
      const refresh = !ui.size && await loadInterface();
      login.resolve();
      login = undefined;
      if (refresh) local.reload();
      win.show();
      win.focus();
      return true;
    } catch {
      return false;
    }
  });
  ipcMain.on("navigate", (event, action, value) => {
    if (isLocal(event)) navigate(action, value);
  });
  ipcMain.on("update", (event, action) => {
    if (!isLocal(event)) return;
    if (action === "prepare") void updates.prepare();
    else if (action === "restart") updates.restart(() => app.quit());
    else local.send("update", updates.state);
  });
  ipcMain.on("progress", (event, message) => {
    if (!browser || event.sender !== browser.webContents || event.senderFrame !== event.sender.mainFrame) return;
    if (progress.save(event.senderFrame.url, message) && !visible) update();
  });
  ipcMain.handle("movie", (event, file) => {
    if (!isLocal(event)) throw new Error("Invalid source");
    return media.open(file);
  });
  ipcMain.handle("mining", async (event, message) => {
    if (!browser || event.sender !== browser.webContents || event.senderFrame !== event.sender.mainFrame)
      return { error: "この接続は許可されていません。" };
    try {
      return await service.fromPlayer(event.senderFrame.url, message);
    } catch {
      return { error: "字幕またはカードを処理できませんでした。" };
    }
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: "appMenu" },
    { label: "ファイル", submenu: [{ role: "close" }] },
    { role: "editMenu" },
    { label: "表示", submenu: [
      ...[["今日", "/"], ["単語帳", "/words"]].map(([label, to], i) => ({
        label, accelerator: "CmdOrCtrl+" + (i + 1), click: () => { if (!login) local.send("tab", to); },
      })),
      { role: "togglefullscreen" },
    ] },
    { role: "windowMenu" },
  ]));
  local.on("did-start-navigation", (_event, _url, inPlace, mainFrame) => {
    if (mainFrame && !inPlace) void media.clear();
  });
  local.on("will-prevent-unload", () => updates.stay());
  win.on("focus", checkUpdates);
  win.on("resize", resize);
  win.on("closed", () => {
    browser?.webContents.close();
    app.quit();
  });
  app.on("second-instance", () => { win.show(); win.focus(); });
  local.on("did-finish-load", () => { if (login) local.send("sign-in"); });
  await loadInterface();
  if (!win.isDestroyed()) void win.loadURL(libraryOrigin + "/");
  checkUpdates();
}

if (app.requestSingleInstanceLock()) app.whenReady().then(start);
else app.quit();
