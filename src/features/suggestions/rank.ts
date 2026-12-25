import { understand, videoKinds, type Level, type ReadWord, type SuggestedVideo, type SuggestionChoice, type Token, type Understanding } from "../../contracts.ts";

export type Ranked = SuggestedVideo & Understanding & { liked: boolean };
type Annotate = (tokens: readonly Token[]) => ReadWord[];

const target = 0.955;
const order = { flow: 0, stretch: 1, easy: 2, hard: 3 } satisfies Record<Level, number>;

function estimator(annotate: Annotate) {
  const read = new Map<string, ReadWord>();
  function look(text: string) {
    let word = read.get(text);
    if (!word) read.set(text, word = annotate([{ text, word: true }])[0] ?? { text, unknown: false });
    return word;
  }
  return ({ words }: SuggestedVideo) =>
    understand(words.flatMap(([count, list]) => list.split(" ").map((text): [ReadWord, number] => [look(text), count])));
}

const traits = ({ genres, tags, channel }: SuggestedVideo) => [...genres.map(String), ...tags, ...(channel ? [channel] : [])];

export function rank(videos: readonly SuggestedVideo[], choices: Record<string, SuggestionChoice>, annotate: Annotate): Ranked[] {
  const estimate = estimator(annotate);
  const tastes = new Map<string, number>();
  const liked = videos.filter(({ id }) => choices[id] === "like");
  for (const trait of liked.flatMap(traits)) tastes.set(trait, (tastes.get(trait) ?? 0) + 1);
  function appeal(video: SuggestedVideo, share: number) {
    const own = traits(video);
    const shared = own.reduce((sum, trait) => sum + (tastes.get(trait) ?? 0), 0) / Math.max(1, liked.length * own.length);
    return 2 * shared + (video.rating || 70) / 100 - 6 * Math.abs(share - target);
  }
  const ranked = videos.flatMap((video) => {
    const result = estimate(video);
    return result ? [{ video: { ...video, ...result, liked: choices[video.id] === "like" }, score: appeal(video, result.share) }] : [];
  }).sort((a, b) => order[a.video.level] - order[b.video.level] || b.score - a.score).map(({ video }) => video);
  const place = new Map<string, number>();
  const turns = new Map(ranked.map((video) => {
    const key = video.level + video.kind;
    const turn = place.get(key) ?? 0;
    place.set(key, turn + 1);
    return [video.id, turn];
  }));
  return ranked.sort((a, b) => order[a.level] - order[b.level] || (turns.get(a.id) ?? 0) - (turns.get(b.id) ?? 0) ||
    videoKinds.indexOf(a.kind) - videoKinds.indexOf(b.kind));
}
