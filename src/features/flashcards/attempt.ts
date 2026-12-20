import { useCallback, useState } from "react";
import { replay, silence } from "./audio.ts";
import { attachTimer, reviewTimer } from "./timer.ts";

export function useAttempt(
  active: boolean,
  audio: File | null | undefined,
  hasImage: boolean,
  observe: (kind: string, data: object) => void,
) {
  const [timer] = useState(reviewTimer);
  const [hint, showHint] = useState(false);
  const [attempt] = useState(() => ({
    attempt: crypto.randomUUID(),
    started: Date.now(),
    prompt: audio ? "audio" : hasImage ? "image" : "text",
    flipMs: -1,
    hintMs: -1,
    promptReplays: 0,
    answerReplays: 0,
    lookups: 0,
    imageLoaded: false,
  }));
  const [shown, reveal] = useState(false);
  const [status, report] = useState("");
  const play = useCallback(() => {
    if (audio) replay(audio, report);
  }, [audio]);
  const mount = useCallback(
    (article: HTMLElement) => {
      if (!active) return;
      observe("prompt", { attempt: attempt.attempt, prompt: attempt.prompt });
      const cleanup = attachTimer(timer, article);
      if (!document.hidden) play();
      return () => {
        cleanup();
        silence();
      };
    },
    [timer, play, active],
  );

  function manualPlay() {
    if (shown) attempt.answerReplays++;
    else attempt.promptReplays++;
    play();
  }
  function flip() {
    if (!active || shown) return;
    attempt.flipMs = timer.elapsed();
    observe("flip", { ...attempt });
    reveal(true);
    play();
  }
  return { timer, attempt, shown, hint, showHint, status, mount, manualPlay, flip };
}
