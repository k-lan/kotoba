import { queryOptions } from "@tanstack/react-query";
import { api, type SuggestionAction, type Suggestions } from "../../contracts.ts";

export const loadVideos = () => import("./videos.tsx");

export async function send(action: SuggestionAction) {
  const response = await fetch(api.suggestions, { method: "POST", body: JSON.stringify(action) });
  if (!response.ok) throw new Error("おすすめを読み込めませんでした。");
  return response;
}

export const suggestionsQuery = queryOptions({
  queryKey: ["suggestions"],
  queryFn: async (): Promise<Suggestions> => (await send({ action: "list" })).json(),
  staleTime: 3600000,
  gcTime: Infinity,
});

export const coverQuery = (id: number) => queryOptions({
  queryKey: ["suggestionCover", id],
  queryFn: async () => new File([await (await send({ action: "cover", id })).blob()], String(id), { type: "image/jpeg" }),
  staleTime: Infinity,
});
