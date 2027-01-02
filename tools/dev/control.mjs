import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { parseArgs } from "node:util";

const help = `Drive the real app with sample data. One session per checkout stays open between commands.

  ./run control open [app|web]        Start it hidden. app: Mac app, on a Mac only. web: website, anywhere
       --phone                        Phone-sized window (web)
       --size 780x560                 Window size. The app's smallest is 780x560
       --slow                         Word saves and the word list take 3 seconds (app)
       --update                       A stand-in update is waiting, which never touches the installed app (app)
       --live                         Real YouTube instead of the stand-in video (app)
  ./run control doctor                Is a session up, which kind, and has it logged errors
  ./run control snapshot              Every visible role and name, including the YouTube overlay
  ./run control click "<name>"        Click by accessible name. --role button and --nth 2 narrow it
  ./run control tap <x,y>             Click a point, such as the gray area around a dialog: 40,400
  ./run control hover "<name>"        Move the pointer over something, without clicking
  ./run control type "<text>"         Type into the focused field
  ./run control press <key>           q, Space, Escape, ArrowRight, Mod+z
  ./run control menu <item>           Choose an app menu item by label or shortcut: 今日, CmdOrCtrl+1 (app)
  ./run control go <path or URL>      /words, /review, or a YouTube link (app)
  ./run control load [file]           Open a video from 今日. Defaults to the 23-second sample
  ./run control wait "<text>"         Wait up to 15 seconds for text to appear
  ./run control seek <seconds>        Move the video, then pause
  ./run control cards                 Mined cards as stored in the library
  ./run control shot <name>           Save a screenshot to private/shots
  ./run control eval "<js>"           Run JavaScript in the page
  ./run control close                 Stop what open started

  --view youtube                      Aim any command at the YouTube view (app)

Output is JSON. "errors" lists what the page has logged since open. Exit code 1 means the command failed.`;

function read() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        phone: { type: "boolean" }, slow: { type: "boolean" }, update: { type: "boolean" }, live: { type: "boolean" }, size: { type: "string" }, help: { type: "boolean", short: "h" },
        role: { type: "string" }, nth: { type: "string" }, view: { type: "string", default: "main" },
      },
    });
  } catch (error) {
    console.log(JSON.stringify({ ok: false, problem: error.message + ". See ./run control --help" }, null, 2));
    process.exit(1);
  }
}

const { values: flags, positionals: [command, ...args] } = read();
const state = resolve(".build/control");
const file = state + "/session.json";

function session() {
  if (!existsSync(file)) return;
  const current = JSON.parse(readFileSync(file, "utf8"));
  try {
    process.kill(current.pid, 0);
    return current;
  } catch {
    return;
  }
}

function errors() {
  return existsSync(state + "/errors.log")
    ? readFileSync(state + "/errors.log", "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];
}

async function until(check, problem, timeout = 15000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(typeof problem === "string" ? problem : await problem());
    await wait(100);
  }
}

async function targets({ port }) {
  const pages = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
  return pages.filter(page => page.type === "page" || page.type === "webview");
}

const isYoutube = page => /^https:\/\/(www|consent|accounts)\.(youtube|google|netflix)\.com/.test(page.url);

async function connect(current) {
  const wanted = page => isYoutube(page) === (flags.view === "youtube") && page.url !== "about:blank" && page.url !== "";
  const page = await until(async () => (await targets(current)).find(wanted),
    "No " + flags.view + " view. " + (flags.view === "youtube" ? "Open one first: ./run control go https://www.youtube.com/watch?v=sample_A-12" : "Run ./run control doctor"));
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  const pending = new Map();
  let id = 0;
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    const job = pending.get(id);
    pending.delete(id);
    if (error) job?.fail(new Error(error.message));
    else job?.done(result);
  };
  function send(method, params = {}) {
    return new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error("The page did not answer " + method + " within 30 seconds. Close and open again")), 30000);
      pending.set(++id, {
        done: result => { clearTimeout(timer); done(result); },
        fail: error => { clearTimeout(timer); fail(error); },
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function run(expression) {
    const { result, exceptionDetails } = await send("Runtime.evaluate", {
      expression, awaitPromise: true, returnByValue: true, userGesture: true,
    });
    if (exceptionDetails) throw new Error((exceptionDetails.exception?.description ?? exceptionDetails.text).split("\n    at ")[0]);
    return result.value;
  }
  return { page, send, run, close: () => socket.close() };
}

async function visible({ send }) {
  const { nodes } = await send("Accessibility.getFullAXTree");
  const quiet = new Set(["generic", "none", "InlineTextBox", "RootWebArea", "paragraph", "LineBreak"]);
  const seen = new Map(nodes.map(node => [node.nodeId, node]));
  function inside(node, name) {
    for (let up = seen.get(node.parentId); up; up = seen.get(up.parentId))
      if (!up.ignored && !quiet.has(up.role?.value) && up.name?.value?.includes(name)) return true;
    return false;
  }
  return nodes.flatMap(node => {
    const role = node.role?.value;
    const name = node.name?.value?.trim() ?? "";
    if (node.ignored || quiet.has(role) || (!name && !node.value)) return [];
    if (role === "StaticText" && inside(node, name)) return [];
    const flag = key => node.properties?.find(property => property.name === key)?.value.value;
    return [{
      role, name, node: node.backendDOMNodeId,
      ...(node.value && { value: node.value.value }), ...(flag("disabled") && { disabled: true }), ...(flag("focused") && { focused: true }),
    }];
  });
}

const line = ({ role, name, value, disabled, focused }) =>
  role + ' "' + name + '"' + (value === undefined ? "" : " = " + value) + (disabled ? " (disabled)" : "") + (focused ? " (focused)" : "");

async function point(page, name) {
  const plain = new Set(["StaticText", "heading", "image", "dialog", "group", "navigation", "status"]);
  let nodes;
  function matches() {
    const fits = nodes.filter(node => (!flags.role || node.role === flags.role) && !node.disabled);
    const exact = fits.filter(node => node.name === name);
    const found = exact.length ? exact : fits.filter(node => node.name.includes(name));
    const controls = found.filter(node => !plain.has(node.role));
    return controls.length ? controls : found;
  }
  const found = await until(async () => {
    nodes = await visible(page);
    const list = matches();
    return list.length && list;
  }, () => 'Nothing enabled is named "' + name + '". On screen:\n' + nodes.map(line).join("\n"), 5000);
  if (found.length > 1 && !flags.nth)
    throw new Error("Several match. Add --role or --nth:\n" + found.map((node, i) => i + 1 + ". " + line(node)).join("\n"));
  const node = found[Number(flags.nth ?? 1) - 1];
  if (!node) throw new Error("Only " + found.length + " match");
  const place = async () => {
    await page.send("DOM.scrollIntoViewIfNeeded", { backendNodeId: node.node });
    return (await page.send("DOM.getContentQuads", { backendNodeId: node.node })).quads[0];
  };
  const moving = `document.getAnimations().some(({ effect, playState }) =>
    playState === "running" && effect.pseudoElement?.startsWith("::view-transition"))`;
  let quad = await place();
  await until(async () => {
    const before = quad;
    await wait(50);
    quad = await place();
    return String(before) === String(quad) && !await page.run(moving);
  }, '"' + name + '" did not stop moving', 5000);
  if (!quad) throw new Error('"' + name + '" is not on screen');
  const at = { x: (quad[0] + quad[4]) / 2, y: (quad[1] + quad[5]) / 2 };
  await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
  return { node, at };
}

async function tap(page, at) {
  for (const type of ["mousePressed", "mouseReleased"])
    await page.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
}

async function click(page, name) {
  const { node, at } = await point(page, name);
  await tap(page, at);
  return { clicked: line(node) };
}

async function press({ send }, chord) {
  const parts = chord.split("+");
  const name = parts.pop();
  const bits = { Mod: process.platform === "darwin" ? 4 : 2, Alt: 1, Control: 2, Meta: 4, Shift: 8 };
  const modifiers = parts.reduce((sum, part) => {
    if (!bits[part]) throw new Error("Unknown modifier " + part + ". Use Mod, Shift, Alt, Control or Meta");
    return sum | bits[part];
  }, 0);
  const codes = { Space: 32, Enter: 13, Escape: 27, Tab: 9, Backspace: 8, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
  if (name.length > 1 && !codes[name]) throw new Error("Unknown key " + name + ". Use one character or " + Object.keys(codes).join(", "));
  const key = name === "Space" ? " " : name;
  const text = name === "Enter" ? "\r" : key.length === 1 && !(modifiers & 7) ? key : undefined;
  const event = {
    key, modifiers, code: codes[name] ? name : /[a-z]/i.test(name) ? "Key" + name.toUpperCase() : /\d/.test(name) ? "Digit" + name : "",
    windowsVirtualKeyCode: codes[name] ?? name.toUpperCase().charCodeAt(0),
  };
  await send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...event, text });
  await send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
  return { pressed: chord };
}

function prepare(program, ...args) {
  const { status, stdout, stderr } = spawnSync(program, args, { encoding: "utf8" });
  if (status !== 0) throw new Error(program + " " + args.join(" ") + " failed:\n" + (stdout + stderr).slice(-4000));
}

async function open(kind = "app") {
  if (!["app", "web"].includes(kind)) throw new Error("Open app or web");
  if (kind === "app" && process.platform !== "darwin")
    throw new Error("The Mac app and mining are tested only on the user's Mac. Use ./run control open web here, and say mining is unverified");
  if (flags.size && !/^\d{3,4}x\d{3,4}$/.test(flags.size)) throw new Error("Give --size as widthxheight, such as 780x560");
  const current = session();
  if (current) throw new Error("A " + current.kind + " session is already open. Use it, or run ./run control close");
  mkdirSync(state, { recursive: true });
  prepare(process.execPath, "node_modules/electron/install.js");
  if (kind === "app") prepare("pnpm", "desktop:bundle");
  const log = openSync(".build/control.log", "w");
  const child = spawn(process.execPath, ["tools/dev/app.mjs", kind, "--hidden", ...(flags.live ? ["--live"] : []), ...(flags.slow ? ["--slow"] : []), ...(flags.update ? ["--update"] : []), ...(flags.phone ? ["--phone"] : []), ...(flags.size ? ["--size", flags.size] : [])],
    { detached: true, stdio: ["ignore", log, log] });
  child.unref();
  const started = await until(() => {
    if (child.exitCode !== null) throw new Error("The app stopped:\n" + readFileSync(".build/control.log", "utf8"));
    const next = session();
    return next?.pid === child.pid && next;
  }, () => "The app did not start:\n" + readFileSync(".build/control.log", "utf8"), 60000);
  const page = await connect(started);
  try {
    await until(async () => (await visible(page)).some(node => node.name === "今日"), "The home page did not load", 30000);
  } finally {
    page.close();
  }
  return { opened: kind, sample: started.mkv };
}

const actions = {
  snapshot: async page => ({ screen: (await visible(page)).map(line) }),
  click: (page, name) => click(page, name),
  async tap(page, place) {
    const [x, y] = place.split(",").map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Give a point as x,y, such as 40,400");
    await tap(page, { x, y });
    return { tapped: place };
  },
  hover: async (page, name) => ({ hovered: line((await point(page, name)).node) }),
  press: (page, key) => press(page, key),
  async menu(page, item) {
    await page.run("console.info(" + JSON.stringify("kotoba-menu:" + item) + ")");
    return { chose: item };
  },
  async type(page, text) {
    await page.send("Input.insertText", { text });
    return { typed: text };
  },
  async go(page, to, current) {
    if (/^https:/.test(to)) {
      if (current.kind !== "app") throw new Error("YouTube needs the Mac app: ./run control open app");
      await page.run("window.kotoba.navigate('open'," + JSON.stringify(to) + ")");
    } else await page.run("location.assign(" + JSON.stringify(to) + ")");
    return { went: to };
  },
  async load(page, video, current) {
    await until(() => page.run("!!document.querySelector('#movieFile')"), "This page has no video picker. In an app session, run ./run control go / first");
    const { root } = await page.send("DOM.getDocument");
    const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#movieFile" });
    const path = resolve(video ?? current.mkv);
    if (!existsSync(path)) throw new Error("No file at " + path);
    await page.send("DOM.setFileInputFiles", { nodeId, files: [path] });
    await until(() => page.run("document.querySelector('video#movie')?.readyState >= 2"), "The video did not load");
    return { loaded: path };
  },
  async wait(page, text) {
    let nodes;
    await until(async () => {
      nodes = await visible(page);
      return nodes.some(node => node.name.includes(text) || String(node.value ?? "").includes(text))
        || nodes.map(node => node.name).join("").includes(text);
    }, () => '"' + text + '" never appeared. On screen:\n' + nodes.map(line).join("\n"));
    return { found: text };
  },
  async seek(page, seconds) {
    const at = Number(seconds);
    if (!Number.isFinite(at)) throw new Error("Give a time in seconds");
    await page.run(`new Promise((done, fail) => {
      const video = document.querySelector("video");
      if (!video) return fail(new Error("No video on this page"));
      video.pause();
      video.addEventListener("seeked", () => setTimeout(done, 300), { once: true });
      video.currentTime = ${at};
    })`);
    return { at };
  },
  async shot(page, name = "screen") {
    const { data } = await page.send("Page.captureScreenshot", { format: "png" });
    mkdirSync("private/shots", { recursive: true });
    const path = resolve("private/shots", name.replace(/[^\w-]/g, "-") + ".png");
    writeFileSync(path, Buffer.from(data, "base64"));
    return { saved: path };
  },
  eval: async (page, expression) => ({ value: await page.run(expression) }),
};
const needs = { click: "a name", tap: "a point", hover: "a name", press: "a key", menu: "an item", type: "text", go: "a path", wait: "text", seek: "a time", eval: "an expression" };

async function main() {
  if (command === "open") return open(args[0]);
  const current = session();
  if (command === "doctor" && !current) return { running: false, next: "./run control open app" };
  if (!current) throw new Error("No session. Start one: ./run control open app");
  if (command === "doctor")
    return { running: true, kind: current.kind, live: current.live, views: (await targets(current)).map(page => page.url) };
  if (command === "close") {
    process.kill(current.pid, "SIGTERM");
    await until(() => !session(), "The app did not stop. Its process is " + current.pid);
    return { closed: current.kind };
  }
  if (command === "cards") {
    const response = await fetch(current.origin + "/api/cards", { method: "POST" });
    return { cards: (await response.json()).items };
  }
  if (!Object.hasOwn(actions, command)) throw new Error("Unknown command " + command + ". See ./run control --help");
  if (!["main", "youtube"].includes(flags.view)) throw new Error("--view is main or youtube");
  if (needs[command] && !args.length) throw new Error(command + " needs " + needs[command]);
  const page = await connect(current);
  try {
    return await actions[command](page, args[0], current);
  } finally {
    page.close();
  }
}

if (flags.help || !command) console.log(help);
else {
  let result;
  try {
    result = { ok: true, ...await main() };
  } catch (error) {
    result = { ok: false, problem: error.message };
    process.exitCode = 1;
  }
  console.log(JSON.stringify({ ...result, errors: errors() }, null, 2));
}
