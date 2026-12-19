import { interval, queue, schedulerFor, type Note } from "./queue.ts";
import { grade, readMedia, save, snapshot, type Grade } from "./store.ts";

export { save };
export { restore } from "./store.ts";

const cache = new Map<string, ReturnType<typeof readMedia>>();

export async function today() {
  if (document.documentElement.dataset["study"] === "cloud") return (await import("./hosted.ts")).hosted();
  const now = new Date();
  const { items, reviewed } = await snapshot(now);
  const { first, upcoming, ...stats } = queue(items, now);
  const media = first ? await (cache.get(first.id) ?? readMedia(first)) : new Map<string, File>();
  for (const id of cache.keys()) if (!upcoming.some(item => item.id === id)) cache.delete(id);
  for (const item of upcoming) {
    if (cache.has(item.id)) continue;
    const pending = readMedia(item);
    cache.set(item.id, pending);
    void pending.catch(() => cache.delete(item.id));
  }
  const choices: { name: string; wait: string; submit: (elapsedMs:number) => ReturnType<typeof grade> }[] = [];
  if (first) {
    const choice = (rating: Grade, name: string) => {
      const { card } = schedulerFor(first).next(first.schedule, now, rating);
      return {
        name,
        wait: interval(+card.due - +now),
        submit: (elapsedMs:number) => grade(first, rating, elapsedMs),
      };
    };
    choices.push(choice(1, "Again"), choice(2, "Hard"), choice(3, "Good"), choice(4, "Easy"));
  }
  const note: Note | undefined = first?.note;
  return { ...stats, reviewed, note, choices, media };
}
