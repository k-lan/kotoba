import { useCallback, useEffect, useRef, useState } from "react";
import { audioVisibility, replay, silence } from "./audio.ts";
import { attachTimer, reviewTimer } from "./timer.ts";

export function useAttempt(
  active: boolean,
  audio: File | null | undefined,
  listening: boolean,
  observe: (kind: string, data: object) => void,
) {
  const slider = useRef<HTMLInputElement>(null);
  const wave = useRef<HTMLDivElement>(null);
  const [timer] = useState(reviewTimer);
  const [attempt] = useState(() => ({
    attempt: crypto.randomUUID(),
    started: Date.now(),
    prompt: listening ? "audio" : "text",
    heard: false,
    flipMs: -1,
    hintMs: -1,
    promptReplays: 0,
    answerReplays: 0,
    lookups: 0,
  }));
  const [shown, reveal] = useState(false);
  const [status, report] = useState("");
  const mount = useCallback(
    (article: HTMLElement) => {
      if (!active) return;
      observe("prompt", { attempt: attempt.attempt, prompt: attempt.prompt });
      return attachTimer(timer, article);
    },
    [timer, active, attempt],
  );
  const progress = useCallback((fraction: number) => {
    const input = slider.current;
    if (!input) return;
    input.valueAsNumber = Math.min(1, fraction) * 1000;
    input.parentElement?.style.setProperty("--played", input.valueAsNumber / 10 + "%");
  }, []);
  const play = useCallback((position = 0) => {
    if (!audio) return;
    progress(position);
    replay(audio, report, {
      position, wave,
      started: () => { if (attempt.flipMs < 0) attempt.heard = true; },
      progress,
    });
  }, [audio, attempt, progress]);
  useEffect(function autoplayCard() {
    if (!active) return;
    if (!shown && !listening) return;
    if (!document.hidden) play();
    let pending = document.hidden;
    const change = () => {
      if (!document.hidden && pending) {
        pending = false;
        play();
      } else audioVisibility();
    };
    document.addEventListener("visibilitychange", change);
    return () => {
      document.removeEventListener("visibilitychange", change);
      silence();
    };
  }, [active, play, shown, listening]);

  function seek(position: number) {
    if (!audio) return;
    if (shown) attempt.answerReplays++;
    else attempt.promptReplays++;
    play(position);
  }
  function manualPlay() {
    if (!audio) return;
    if (shown) attempt.answerReplays++;
    else if (attempt.heard || !listening) attempt.promptReplays++;
    play();
  }
  function flip() {
    if (!active || shown) return;
    if (!listening) attempt.prompt = "text";
    attempt.flipMs = timer.elapsed();
    observe("flip", { ...attempt });
    reveal(true);
  }
  return { wave, slider, progress, seek, timer, attempt, shown, status, mount, manualPlay, flip };
}
