import { hidden, normalize, type Word } from "./data.ts";
import type { Progress } from "./learning.ts";

export function coverage(words: Word[], progress: Progress | undefined) {
  const states = new Map<string, string>();
  const listening = new Set<string>();
  const heard = new Set<string>();
  const estimate = new Set<string>();
  for (const word of words) {
    if (hidden(word)) continue;
    const key = normalize(word.word.trim()) + "\n" + normalize(word.reading.trim() || word.word.trim());
    const score = progress?.map.get(word.id);
    const confirmed = (score?.listeningDays ?? 0) >= 2;
    if (confirmed) {
      listening.add(word.id);
      heard.add(key);
    }
    if (confirmed || progress?.category(word.id) === "安定" ||
        (word.status.toUpperCase() === "KNOWN" && !score?.misses && !score?.hard)) {
      states.set(word.id, "習得済み");
      estimate.add(key);
    } else {
      states.set(word.id, score || word.status.toUpperCase() === "DECK" ? "学習中" : "未習得");
    }
  }
  return { states, listening, heard: heard.size, estimate: estimate.size };
}
