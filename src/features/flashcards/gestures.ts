export const covers = 'dialog[open],[role="dialog"],[role="menu"]';

export function trackPosition(clientX: number, track: Pick<DOMRect, "left" | "width">) {
  return track.width > 0 ? Math.min(1, Math.max(0, (clientX - track.left) / track.width)) : 0;
}

export function tapZones(article: HTMLElement, tap: (zone: "left" | "right") => void, pointer: { current: PointerEvent | undefined }, front = false) {
  const cancel = () => { pointer.current = undefined; };
  article.onpointerdown = event => {
    cancel();
    if (document.querySelector('[data-slot="word-popover"]')) return;
    if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return;
    if (!event.target.closest("button, [role=button], a, input, select, textarea, [data-playback]")) pointer.current = event;
  };
  article.onpointermove = event => {
    if (pointer.current && Math.hypot(event.clientX-pointer.current.clientX, event.clientY-pointer.current.clientY) > 12) cancel();
  };
  article.onpointercancel = article.onscroll = cancel;
  function finish(event: MouseEvent) {
    const down = pointer.current;
    cancel();
    if (!down || event.timeStamp-down.timeStamp > 500 || !window.getSelection()?.isCollapsed) return;
    if (Math.hypot(event.clientX-down.clientX, event.clientY-down.clientY) > 12) return;
    const rect = article.getBoundingClientRect();
    const x = (event.clientX-rect.left) / rect.width;
    tap(x < 0.5 ? "left" : "right");
  }
  article.onpointerup = event => {
    if (front && event.pointerId === pointer.current?.pointerId) finish(event);
  };
  article.onclick = finish;
}

async function requestMotion() {
  try {
    if ("requestPermission" in DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === "function")
      return await DeviceMotionEvent.requestPermission() === "granted";
    return true;
  } catch {
    return false;
  }
}

export const requestShake = typeof DeviceMotionEvent !== "undefined" && navigator.maxTouchPoints ? requestMotion : undefined;

export function listenForShake(undo: () => void) {
  let previous = 0;
  let last = -Infinity;
  function motion(event: DeviceMotionEvent) {
    const data = event.accelerationIncludingGravity;
    if (!data || document.hidden || document.querySelector(covers)) return;
    const {x,y,z} = data;
    if (x === null || y === null || z === null) return;
    const magnitude = Math.hypot(x,y,z);
    const peak = previous < 16 && magnitude > 24;
    previous = magnitude;
    if (!peak) return;
    const gap = event.timeStamp - last;
    if (gap < 80) return;
    last = event.timeStamp;
    if (gap < 550) {
      last += 1500;
      undo();
    }
  }
  window.addEventListener("devicemotion", motion);
  return () => window.removeEventListener("devicemotion", motion);
}
