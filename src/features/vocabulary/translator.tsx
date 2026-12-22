import { useQuery } from "@tanstack/react-query";
import { api } from "../../contracts.ts";
import { request } from "./data.ts";

async function translate(text: string, signal: AbortSignal) {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, 400);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });
  const response = await request(api.translate, { text }, "翻訳できませんでした。", { 503: "この環境では翻訳を利用できません。" }, signal);
  const result: { output: string; target: "ja" | "en" } = await response.json();
  return result;
}

export function useTranslation(text: string) {
  return useQuery({
    queryKey: ["translation", text],
    enabled: !!text,
    queryFn: ({ signal }) => translate(text, signal),
    retry: false,
    staleTime: Infinity,
    gcTime: 60000,
    refetchOnWindowFocus: false,
  });
}
