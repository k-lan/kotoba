import { interval, queue, schedulerFor, type Note } from "./queue.ts";
import { grade, readMedia, save, snapshot, type Grade } from "./store.ts";

export { save };
export { restore } from "./store.ts";

export async function today() {
  if (document.documentElement.dataset["study"] === "cloud") return (await import("./hosted.ts")).hosted();
  const now = new Date();
  const { items, reviewed } = await snapshot(now);
  const { first, ...stats } = queue(items, now);
  const media = first ? await readMedia(first) : new Map<string, File>();
  const choices: { name: string; wait: string; submit: () => Promise<void> }[] = [];
  if (first) {
    const choice = (rating: Grade, name: string) => {
      const { card } = schedulerFor(first).next(first.schedule, now, rating);
      return {
        name,
        wait: interval(+card.due - +now),
        submit: () => grade(first, rating),
      };
    };
    choices.push(choice(1, "Again"), choice(2, "Hard"), choice(3, "Good"), choice(4, "Easy"));
  }
  const note: Note | undefined = first?.note;
  return { ...stats, reviewed, note, choices, media };
}
