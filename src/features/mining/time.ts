import { queueLookups } from "../../lookup-queue.ts";

export type Activity = "watching" | "mining";
export type ReportTime = (activity: Activity, ms: number) => void;
const flushMs = 60000;
const idleMs = 60000;
const gapMs = 5000;
const session = crypto.randomUUID();

export function studyTime(activity: Activity, ms: number, source: string) {
  return { id: crypto.randomUUID(), session, kind: "time", at: Date.now(), activity, durationMs: Math.round(ms), source };
}

export function saveTime(activity: Activity, ms: number) {
  void queueLookups([studyTime(activity, ms, "mine")]).catch(() => undefined);
}

export function studyMeter(send: ReportTime, now = () => performance.now()) {
  const totals = new Map<Activity, number>();
  let last = now();
  let flushed = last;
  let touched = last;
  let current: Activity | undefined;
  function flush() {
    flushed = now();
    for (const [activity, ms] of totals) {
      if (ms < 1000) continue;
      totals.delete(activity);
      send(activity, ms);
    }
  }
  function tick(activity: Activity | undefined) {
    const time = now();
    const gap = time - last;
    last = time;
    if (current && gap <= gapMs) totals.set(current, (totals.get(current) ?? 0) + gap);
    current = activity === "mining" && time - touched >= idleMs ? undefined : activity;
    if (time - flushed >= flushMs) flush();
  }
  return { tick, flush, touch: () => { touched = now(); } };
}

export function trackTime(node: HTMLElement, playing: () => boolean, send: ReportTime) {
  const meter = studyMeter(send);
  const root = node.getRootNode();
  function update() {
    const working = node.dataset["working"] !== undefined ||
      (root instanceof ShadowRoot || root instanceof Document) && !!root.querySelector(".mining-meaning");
    meter.tick(working ? "mining" : playing() ? "watching" : undefined);
  }
  function finish() {
    update();
    meter.flush();
  }
  const controller = new AbortController();
  for (const event of ["pointermove", "pointerdown", "keydown", "wheel"])
    window.addEventListener(event, meter.touch, { capture: true, passive: true, signal: controller.signal });
  window.addEventListener("pagehide", finish, { signal: controller.signal });
  const timer = window.setInterval(update, 1000);
  update();
  return () => {
    clearInterval(timer);
    controller.abort();
    finish();
  };
}
