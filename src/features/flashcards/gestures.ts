export function tapZones(article: HTMLElement, tap: (zone: "left" | "middle" | "right") => void) {
  let start: PointerEvent | undefined;
  const cancel = () => { start = undefined; };
  article.onpointerdown = event => {
    cancel();
    if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return;
    if (!event.target.closest("button, a, input, select")) start = event;
  };
  article.onpointermove = event => {
    if (start && Math.hypot(event.clientX-start.clientX, event.clientY-start.clientY) > 12) cancel();
  };
  article.onpointercancel = article.onscroll = cancel;
  article.onclick = event => {
    const down = start;
    cancel();
    if (!down || event.timeStamp-down.timeStamp > 500 || !window.getSelection()?.isCollapsed) return;
    if (Math.hypot(event.clientX-down.clientX, event.clientY-down.clientY) > 12) return;
    const rect = article.getBoundingClientRect();
    const x = (event.clientX-rect.left) / rect.width;
    tap(x < 1/3 ? "left" : x > 2/3 ? "right" : "middle");
  };
}

export function enableShake(button: HTMLButtonElement, undo: () => void) {
  if (typeof DeviceMotionEvent === "undefined" || !navigator.maxTouchPoints) return;
  button.hidden = false;
  let previous = 0;
  let last = -Infinity;
  function motion(event: DeviceMotionEvent) {
    const data = event.accelerationIncludingGravity;
    if (!data || document.hidden || document.querySelector("dialog[open]")) return;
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
  button.onclick = async () => {
    const enable = button.getAttribute("aria-pressed") !== "true";
    if (enable) {
      try {
        if ("requestPermission" in DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === "function"
          && await DeviceMotionEvent.requestPermission() !== "granted") throw new Error();
      } catch {
        button.textContent = "Motion unavailable";
        button.disabled = true;
        return;
      }
      last = -Infinity;
      window.addEventListener("devicemotion", motion);
    } else window.removeEventListener("devicemotion", motion);
    button.setAttribute("aria-pressed", String(enable));
    button.textContent = enable ? "Shake to undo · On" : "Shake to undo";
  };
}
