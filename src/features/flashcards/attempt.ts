import { useCallback, useRef, useState } from "react";
import { replay, silence } from "./audio.ts";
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
      const cleanup = attachTimer(timer, article);
      return () => {
        cleanup();
        silence();
      };
    },
    [timer, active, attempt],
  );
  const play = useCallback((position = 0) => {
    if (!audio) return;
    if (slider.current) slider.current.value = String(position * 1000);
    replay(audio, report, {
      position, wave: wave.current,
      started: () => { if (attempt.flipMs < 0) attempt.heard = true; },
      progress: value => { if (slider.current) slider.current.value = String(value * 1000); },
    });
  }, [audio, attempt]);
  const autoplay = useCallback(() => {
    if (!document.hidden && (shown || listening)) play();
  }, [play, shown, listening]);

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
  return { wave, slider, seek, timer, attempt, shown, status, mount, autoplay, manualPlay, flip };
}
