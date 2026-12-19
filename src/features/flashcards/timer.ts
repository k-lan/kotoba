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
