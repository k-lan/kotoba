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
      return { duration: 5, sampleRate: 24, getChannelData: () => new Float32Array(120).fill(1, 24, 48) };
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
  assert.equal(bars[2].style.transform, "scaleY(0.12)");
  clock = 0.5;
  await play(0.2);
  assert.equal(decodes, 1);
  assert.deepEqual(starts.map(s => s.offset), [4, 1]);
  assert.equal(bars[2].style.transform, "scaleY(1)");
  starts[0].end();
  assert.equal(progress, 0.2);
  clock = 1.75;
  frame();
  assert.equal(progress, 0.45);
  assert.equal(bars[2].style.transform, "scaleY(0.12)");
  starts[1].end();
  assert.equal(progress, 1);
  assert.equal(frame, undefined);
  await play(0.3);
  assert.equal(progress, 0.3);
});
