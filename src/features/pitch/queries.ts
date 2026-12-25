import { queryOptions } from "@tanstack/react-query";
import { api, type PitchHistory } from "../../contracts.ts";

export const pitchQuery = queryOptions({
  queryKey: ["pitch"],
  staleTime: Infinity,
  gcTime: 0,
  async queryFn(): Promise<PitchHistory> {
    const response = await fetch(api.pitch, { method: "POST" });
    if (response.status === 401) location.replace("/");
    if (!response.ok) throw new Error("問題を読み込めませんでした。");
    return response.json();
  },
});
