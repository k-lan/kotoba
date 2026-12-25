import { queryOptions } from "@tanstack/react-query";
import { api, type PitchLevel, type PitchRound } from "../../contracts.ts";

export const pitchQuery = (level: PitchLevel) => queryOptions({
  queryKey: ["pitch", level],
  staleTime: Infinity,
  gcTime: 0,
  async queryFn(): Promise<PitchRound> {
    const response = await fetch(api.pitch, { method: "POST", body: JSON.stringify({ level }) });
    if (response.status === 401) location.replace("/");
    if (!response.ok) throw new Error("問題を読み込めませんでした。");
    return response.json();
  },
});
