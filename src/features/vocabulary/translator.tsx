import { useQuery } from "@tanstack/react-query";
import { api } from "../../contracts.ts";

async function translate(text: string, signal: AbortSignal) {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, 400);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });
  const response = await fetch(api.translate, {
    method: "POST", signal, body: JSON.stringify({ text }),
  });
  if (response.status === 401) location.replace("/");
  if (response.status === 503) throw new Error("この環境では翻訳を利用できません。");
  if (!response.ok) throw new Error("翻訳できませんでした。");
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
