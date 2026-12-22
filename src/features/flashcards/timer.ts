import { covers } from "./gestures.ts";

export function reviewTimer(now = () => performance.now()) {
  let start: number | undefined;
  let total = 0;
  function update(active: boolean) {
    const time = now();
    if (start !== undefined) {
      const gap = time - start;
      if (gap <= 60000) total = Math.min(60000, total + gap);
    }
    start = active ? time : undefined;
  }
  return {
    reset(active: boolean) {
      total = 0;
      start = active ? now() : undefined;
    },
    update,
    elapsed() {
      update(start !== undefined);
      return Math.round(total);
    },
    finish() {
      update(false);
      return Math.round(total);
    },
  };
}

export function attachTimer(timer: ReturnType<typeof reviewTimer>, article: HTMLElement) {
  const active = () =>
    !document.hidden &&
    !document.querySelector("#desktop:not([hidden])") &&
    !article.classList.contains("editing") &&
    !document.querySelector(covers);
  let ticking = active();
  timer.reset(ticking);
  const update = () => {
    ticking = active();
    timer.update(ticking);
  };
  const observer = new MutationObserver(() => {
    if (ticking !== active()) update();
  });
  observer.observe(document.body, { childList: true });
  for (const element of document.querySelectorAll("#desktop,dialog"))
    observer.observe(element, { attributes: true, attributeFilter: ["hidden", "open"] });
  observer.observe(article, { attributes: true, attributeFilter: ["class"] });
  const controller = new AbortController();
  for (const event of ["visibilitychange", "pointerdown", "keydown"])
    document.addEventListener(event, update, { capture: true, signal: controller.signal });
  return () => {
    observer.disconnect();
    controller.abort();
  };
}
