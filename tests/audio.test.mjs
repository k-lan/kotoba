import { test } from "node:test";
import assert from "node:assert/strict";
import { replay, silence } from "../src/features/flashcards/audio.ts";
import { trackPosition } from "../src/features/flashcards/gestures.ts";

test("seeking uses the full track and clamps drags outside it", () => {
  const track = { left: 120, width: 250 };
  assert.deepEqual([10, 120, 320, 170, 370, 420].map(x => trackPosition(x, track)), [0, 0, 0.8, 0.2, 1, 1]);
  assert.equal(trackPosition(0, { left: 0, width: 0 }), 0);
});

test("preloaded audio finds newly mounted bars and a late end cannot undo a seek", async t => {
  const starts = [];
  let clock = 0;
  let decodes = 0;
  let frame;
  globalThis.AudioContext = class {
    state = "running";
    get currentTime() { return clock; }
    async decodeAudioData() {
      decodes++;
      const samples = Float32Array.from({ length: 40000 }, (_, i) => i > 7200 && i < 16800 ? 0.5 * Math.sin(2 * Math.PI * 600 * i / 8000) : 0);
      return { duration: 5, sampleRate: 8000, getChannelData: () => samples };
    }
    createBufferSource() {
      return {
        connect() {}, disconnect() {}, stop() {},
        start(time, offset) { starts.push({ time, offset, end: this.onended }); },
      };
    }
  };
  globalThis.requestAnimationFrame = callback => { frame = callback; return 1; };
  globalThis.cancelAnimationFrame = () => { frame = undefined; };
  globalThis.matchMedia = () => ({ matches: false });
  t.after(() => {
    silence();
    delete globalThis.AudioContext;
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
    delete globalThis.matchMedia;
  });

  const file = new File(["clip"], "clip.wav");
  const bars = Array.from({ length: 6 }, () => ({ style: { removeProperty() {} } }));
  const wave = { current: null };
  let progress;
  const play = position => new Promise(started => replay(file, message => assert.equal(message, ""), {
    position, wave, started, progress: value => { progress = value; },
  }));
  const first = play(0.8);
  wave.current = { querySelectorAll: () => bars };
  await first;
  assert.equal(bars[2].style.height, "4px");
  clock = 0.5;
  await play(0.2);
  assert.equal(decodes, 1);
  assert.deepEqual(starts.map(s => s.offset), [4, 1]);
  assert.ok(parseFloat(bars[2].style.height) > 30);
  assert.equal(bars[5].style.height, "4px");
  starts[0].end();
  assert.equal(progress, 0.2);
  clock = 2;
  frame();
  assert.equal(progress, 0.5);
  assert.equal(bars[2].style.height, "4px");
  starts[1].end();
  assert.equal(progress, 1);
  assert.equal(frame, undefined);
  await play(0.3);
  assert.equal(progress, 0.3);
});

test("returning to a review restarts only interrupted audio and escapes a stuck Safari resume", async t => {
  const { audioVisibility, replay, silence } = await import("../src/features/flashcards/audio.ts?foreground");
  const calls = [];
  let state = "running";
  let unblock;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  Object.defineProperty(navigator, "userActivation", { configurable:true, value:{isActive:true} });
  globalThis.document = {hidden:false};
  globalThis.AudioContext = class {
    get state() { return state; }
    currentTime = 0;
    resume() { return new Promise(resolve => { unblock = resolve; }); }
    async close() { calls.push("close"); }
    async decodeAudioData() {
      return {duration:2, getChannelData:()=>new Float32Array(8000),sampleRate:8000};
    }
    createBufferSource() {
      return { connect() {}, disconnect() {}, start() { calls.push("start"); }, stop() { calls.push("stop"); } };
    }
  };
  globalThis.Audio = class {
    async play() { calls.push("fallback"); }
    pause() {}
    removeAttribute() {}
  };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  t.after(() => {
    silence();
    delete navigator.userActivation;
    for (const key of ["AudioContext","Audio","document","requestAnimationFrame","cancelAnimationFrame"]) delete globalThis[key];
  });
  const file = new File(["clip"], "clip.wav");
  const play = () => replay(file, () => {}, {wave:{current:null},started() {},progress() {},position:0});
  const flush = () => new Promise(resolve => setImmediate(resolve));
  function visible(value) {
    document.hidden = !value;
    audioVisibility();
  }
  play();
  await flush();
  visible(false);
  visible(true);
  await flush();
  assert.deepEqual(calls, ["start","stop","start"]);
  silence();
  visible(false);
  visible(true);
  await flush();
  assert.deepEqual(calls, ["start","stop","start","stop"]);
  state = "interrupted";
  play();
  t.mock.timers.tick(800);
  state = "running";
  unblock();
  await flush();
  assert.deepEqual(calls.slice(4), ["close","fallback"]);
  play();
  await flush();
  t.mock.timers.tick(800);
  assert.deepEqual(calls.slice(6), ["start","stop","close","fallback"]);
});

test("the bars follow the recording when the browser falls back to its plain player", async t => {
  const { replay, silence } = await import("../src/features/flashcards/audio.ts?plain");
  let frame;
  globalThis.Audio = class {
    currentTime = 0.5;
    duration = 1;
    async play() {}
    pause() {}
    removeAttribute() {}
  };
  globalThis.OfflineAudioContext = class {
    async decodeAudioData() {
      return { duration: 1, sampleRate: 8000, getChannelData: () => Float32Array.from({ length: 8000 }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 600 * i / 8000)) };
    }
  };
  globalThis.requestAnimationFrame = callback => { frame = callback; return 1; };
  globalThis.cancelAnimationFrame = () => {};
  t.after(() => {
    silence();
    for (const key of ["Audio", "OfflineAudioContext", "requestAnimationFrame", "cancelAnimationFrame"]) delete globalThis[key];
  });
  const bars = Array.from({ length: 6 }, () => ({ style: { removeProperty() {} } }));
  await new Promise(started => replay(new File(["clip"], "clip.wav"), message => assert.equal(message, ""), {
    position: 0, wave: { current: { querySelectorAll: () => bars } }, started, progress() {},
  }));
  await new Promise(resolve => setImmediate(resolve));
  frame();
  assert.ok(parseFloat(bars[2].style.height) > 30);
  assert.equal(bars[0].style.height, "4px");
});
