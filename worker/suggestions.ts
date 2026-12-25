import { z } from "zod";
import { videoKinds, type SuggestedVideo, type SuggestionAction, type SuggestionChoice, type Suggestions, type VideoKind } from "../src/contracts.ts";
import { empty, oversized } from "./reply.ts";

type Store = { DB: D1Database; MEDIA: R2Bucket };
type Shelf = { videos: SuggestedVideo[]; next: Record<VideoKind, number>; seen: number[]; similar: number[]; expanded: number[] };

const site = "https://api.jiten.moe/api/media-deck/";
const types = { anime: 1, drama: 2, film: 3, youtube: 11 } satisfies Record<VideoKind, number>;
const room = { youtube: 48, anime: 20, drama: 16, film: 16 } satisfies Record<VideoKind, number>;
const shelfKey = "suggestions/shelf.json";
const firstName = 5000000;
const pageSize = 200;
const refreshMs = 6 * 3600000;

const deck = z.object({
  deckId: z.number(), originalTitle: z.string(), mediaType: z.number(),
  genres: z.array(z.number()).nullish(), tags: z.array(z.object({ name: z.string() })).nullish(),
  externalRating: z.number().nullish(), speechSpeed: z.number().nullish(), speechDuration: z.number().nullish(),
  runtimeSeconds: z.number().nullish(), medianChildRuntimeSeconds: z.number().nullish(), childrenDeckCount: z.number().nullish(),
  links: z.array(z.object({ url: z.string() })).nullish(),
});
type Deck = z.infer<typeof deck>;
const page = z.object({ data: z.array(deck) });
const detail = z.object({ data: z.object({ mainDeck: deck, subDecks: z.array(deck).nullish() }) });
const similar = z.array(z.object({ deck: z.object({ deckId: z.number(), mediaType: z.number() }) }));

const vocabulary = z.object({
  totalItems: z.number(),
  data: z.object({ words: z.array(z.object({ wordId: z.number(), mainReading: z.object({ text: z.string() }), occurrences: z.number() })) }),
});
type Entry = z.infer<typeof vocabulary>["data"]["words"][number];

export function countWords(entries: readonly Entry[]) {
  const counts = new Map<number, string[]>();
  for (const { wordId, mainReading, occurrences } of entries) {
    const word = mainReading.text.replace(/\[[^\]]*\]/g, "");
    if (!word || /\s/.test(word) || wordId >= firstName) continue;
    const words = counts.get(occurrences) ?? [];
    words.push(word);
    counts.set(occurrences, words);
  }
  return [...counts].sort(([a], [b]) => b - a).map(([count, words]): [number, string] => [count, words.join(" ")]);
}

const videoId = (item: Deck) => item.links?.map(({ url }) => /^https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})$/.exec(url)?.[1]).find(Boolean);

async function read(bucket: R2Bucket): Promise<Shelf> {
  const saved = await bucket.get(shelfKey);
  return saved ? saved.json() : { videos: [], next: { youtube: 0, anime: 0, drama: 0, film: 0 }, seen: [], similar: [], expanded: [] };
}

async function choices(db: D1Database) {
  const { results } = await db.prepare(`SELECT payload->>'$.id' id,payload->>'$.choice' choice FROM observations
    WHERE kind='suggestionChoice' ORDER BY rowid`).all<{ id: number; choice: SuggestionChoice | null }>();
  const latest = new Map(results.map(({ id, choice }) => [String(id), choice]));
  return new Map([...latest].flatMap(([id, choice]): [string, SuggestionChoice][] => choice ? [[id, choice]] : []));
}

async function ask(send: typeof fetch, path: string) {
  const response = await send(site + path, { redirect: "manual", signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Jiten HTTP ${response.status} for ${path}: ${(await response.text()).slice(0, 300)}`);
  return response;
}

function paced(send: typeof fetch, gapMs: number): typeof fetch {
  let ready = 0;
  return async (...input) => {
    const wait = ready - Date.now();
    ready = Math.max(ready, Date.now()) + gapMs;
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    return send(...input);
  };
}

async function wordsOf(send: typeof fetch, id: number) {
  const entries = new Map<string, Entry>();
  for (let offset = 0, total = 1; offset < total; offset += pageSize) {
    const { totalItems, data } = vocabulary.parse(await (await ask(send, `${id}/vocabulary?sortBy=deckFreq&limit=${pageSize}&offset=${offset}`)).json());
    for (const entry of data.words) entries.set(entry.wordId + " " + entry.mainReading.text, entry);
    total = totalItems;
  }
  return countWords([...entries.values()]);
}

async function candidate(send: typeof fetch, shelf: Shelf, kind: VideoKind): Promise<{ item: Deck; channel?: Deck } | undefined> {
  const seen = new Set(shelf.seen);
  if (kind !== "youtube") {
    const at = shelf.similar.findIndex(id => !seen.has(id));
    const near = at < 0 ? undefined : shelf.similar.splice(at, 1)[0];
    if (near !== undefined) {
      const { data } = detail.parse(await (await ask(send, near + "/detail?pageSize=1")).json());
      return { item: data.mainDeck };
    }
    const query = new URLSearchParams({
      mediaType: String(types[kind]), sortBy: "popularity", difficultyMin: "1", difficultyMax: "3.3",
      excludeGenres: "5,18", excludeSequels: "true", limit: "10", offset: String(shelf.next[kind]),
    });
    const { data } = page.parse(await (await ask(send, "get-media-decks?" + query)).json());
    const index = data.findIndex(({ deckId }) => !seen.has(deckId));
    shelf.next[kind] += index < 0 ? data.length : index + 1;
    if (!data.length) shelf.next[kind] = 0;
    const item = data[index];
    return item && { item };
  }
  const lists = await Promise.all([0, 50].map(async offset =>
    page.parse(await (await ask(send, "get-media-decks?mediaType=11&sortBy=popularity&limit=50&offset=" + offset)).json()).data));
  const lessons = (channel: Deck) => channel.tags?.some(({ name }) => name === "Learner Content") ?? false;
  const all = lists.flat();
  const channels = [
    ...all.filter(channel => !lessons(channel)).map((channel, i) => ({ channel, place: i })),
    ...all.filter(lessons).map((channel, i) => ({ channel, place: i * 2 + 1.5 })),
  ].sort((a, b) => a.place - b.place);
  const channel = channels[shelf.next.youtube++ % Math.max(1, channels.length)]?.channel;
  if (!channel) return;
  const { data } = detail.parse(await (await ask(send, channel.deckId + "/detail?pageSize=100")).json());
  const item = data.subDecks?.findLast(video => {
    const length = video.runtimeSeconds ?? 0;
    return !seen.has(video.deckId) && videoId(video) && length >= 180 && length <= 2700;
  });
  return item && { item, channel };
}

async function fetchVideo(send: typeof fetch, bucket: R2Bucket, { item, channel }: { item: Deck; channel?: Deck }): Promise<SuggestedVideo | undefined> {
  const kind = videoKinds.find(name => types[name] === item.mediaType);
  if (!kind) return;
  const words = await wordsOf(send, item.deckId);
  if (words.reduce((sum, [count, text]) => sum + count * text.split(" ").length, 0) < 200) return;
  const cover = await send(`https://cdn.jiten.moe/${item.deckId}/cover.jpg`, { redirect: "manual", signal: AbortSignal.timeout(15000) }).catch(() => undefined);
  if (cover?.ok) await bucket.put("suggestions/cover/" + item.deckId, await cover.arrayBuffer());
  const from = channel ?? item;
  const video = videoId(item);
  const episodes = item.childrenDeckCount || 1;
  const seconds = item.runtimeSeconds ?? item.medianChildRuntimeSeconds ?? 0;
  return {
    id: item.deckId, kind, title: item.originalTitle, words, episodes,
    ...(channel && { channel: channel.originalTitle }), ...(video && { video }),
    minutes: Math.round(seconds / 60),
    genres: from.genres ?? [], tags: from.tags?.slice(0, 12).map(({ name }) => name) ?? [],
    rating: from.externalRating ?? 0, speed: Math.round(item.speechSpeed ?? 0), at: Date.now(),
  };
}

export async function gather({ DB, MEDIA }: Store, request: typeof fetch = (...input) => fetch(...input), now = Date.now(), gapMs = 750) {
  const send = paced(request, gapMs);
  const [shelf, chosen] = await Promise.all([read(MEDIA), choices(DB)]);
  const hidden = ({ id }: { id: number }) => chosen.get(String(id)) === "hide";
  const before = shelf.videos.length;
  shelf.videos = shelf.videos.filter(video => !hidden(video));
  let changed = shelf.videos.length !== before;
  const lacking = () => videoKinds.map(kind => ({ kind, full: shelf.videos.filter(video => video.kind === kind).length / room[kind] }))
    .sort((a, b) => a.full - b.full)[0];
  let wanted = shelf.videos.length < 24 ? 6 : 1;
  if ((lacking()?.full ?? 1) >= 1) {
    const newest = Math.max(...shelf.videos.map(({ at }) => at));
    const oldest = shelf.videos.filter(({ id }) => !chosen.has(String(id))).sort((a, b) => a.at - b.at)[0];
    if (!oldest || now - newest < refreshMs) wanted = 0;
    else shelf.videos = shelf.videos.filter(video => video !== oldest);
  }
  try {
    const liked = shelf.videos.find(({ id, kind }) => kind !== "youtube" && chosen.get(String(id)) === "like" && !shelf.expanded.includes(id));
    if (liked && wanted) {
      shelf.expanded.push(liked.id);
      changed = true;
      for (const { deck: { deckId, mediaType } } of similar.parse(await (await ask(send, `get-similar-decks/${liked.id}?limit=6`)).json()))
        if (mediaType <= 3 && !shelf.seen.includes(deckId)) shelf.similar.push(deckId);
    }
    for (; wanted > 0; wanted--) {
      const kind = lacking()?.kind;
      const found = kind && await candidate(send, shelf, kind);
      changed = true;
      if (!found) continue;
      const video = await fetchVideo(send, MEDIA, found);
      shelf.seen.push(found.item.deckId);
      if (video) shelf.videos.push(video);
    }
  } catch (error) {
    console.error("Video suggestions stopped: " + (error instanceof Error ? error.message : "unknown"));
  }
  if (changed) await MEDIA.put(shelfKey, JSON.stringify(shelf));
  console.log(`Video suggestions: ${shelf.videos.length} ready`);
}

async function list({ DB, MEDIA }: Store) {
  const [shelf, chosen] = await Promise.all([read(MEDIA), choices(DB)]);
  return Response.json({
    videos: shelf.videos.filter(({ id }) => chosen.get(String(id)) !== "hide"), choices: Object.fromEntries(chosen),
  } satisfies Suggestions);
}

export async function suggestions(env: Store, request: Request) {
  if (oversized(request, 1024)) return empty(413);
  const body = await request.json<SuggestionAction>().catch(() => null);
  if (body?.action === "list") return list(env);
  if (!body || !Number.isSafeInteger(body.id)) return empty(400);
  if (body.action === "cover") {
    const cover = await env.MEDIA.get("suggestions/cover/" + body.id);
    return cover ? new Response(cover.body, { headers: { "Content-Type": "image/jpeg" } }) : empty(404);
  }
  if (body.action !== "choose" || ![null, "like", "hide"].includes(body.choice)) return empty(400);
  await env.DB.prepare("INSERT INTO observations(id,session,kind,at_ms,payload) VALUES(?,'suggestions','suggestionChoice',?,?)")
    .bind(crypto.randomUUID(), Date.now(), JSON.stringify({ id: body.id, choice: body.choice })).run();
  return empty(204);
}
