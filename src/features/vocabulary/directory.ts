import { api } from "../../contracts.ts";
import { hidden, noise, normalize, type Word } from "./data.ts";

export interface Term {
  word:string;
  reading:string;
  meaning:string;
  focus:boolean;
}

export interface Suggestions {
  alternatives:{style?:"casual"|"polite"|"alternative";ja:string;nuance:string}[];
  terms:Term[];
}

export interface Entry {
  id:string;
  english:string;
  context:string;
  notes:string;
  created:number;
  suggestions:Suggestions | null;
}

export function key(word:Pick<Word,"word"|"reading">) {
  return normalize(word.word)+"\n"+normalize(word.reading || word.word);
}

export function directory(base:ReadonlyMap<string,Word>, entries:Entry[]) {
  const terms = new Map<string,Pick<Word,"word"|"reading"|"status"> & {count:number;marked:number;meaning:string}>();
  for (const entry of entries) {
    const seen = new Set<string>();
    const marked = new Set<string>();
    for (const term of entry.suggestions?.terms ?? []) {
      const k = key(term);
      const source = base.get(k);
      if (source ? hidden(source) : noise(term.word)) continue;
      const item = terms.get(k) ?? {
        ...(source ?? {word:term.word,reading:term.reading,status:""}),
        status:source?.status === "IGNORED" ? "UNKNOWN" : source?.status ?? "",
        meaning:term.meaning,count:0,marked:0,
      };
      if (!seen.has(k)) item.count++;
      if (term.focus && !marked.has(k)) {
        item.marked++;
        marked.add(k);
      }
      seen.add(k);
      terms.set(k,item);
    }
  }
  const candidates = [...terms.values()]
    .filter(t => t.marked || !["KNOWN","IGNORED"].includes(t.status.toUpperCase()))
    .sort((a,b) => b.marked-a.marked || b.count-a.count);
  return {terms,candidates};
}

export async function post(action:string, fields:object = {}) {
  const response = await fetch(api.expressions, {method:"POST",body:JSON.stringify({action,...fields})});
  if (response.status === 401) location.replace("/");
  if (response.status === 409) throw new Error("別の画面で更新されました。リストを開き直してください。");
  if (response.status === 503) throw new Error("保存済みです。Claude の API キーが未設定です。");
  if (!response.ok) throw new Error(action === "generate"
    ? "保存済みです。表現を取得できませんでした。もう一度お試しください。"
    : "更新できませんでした。内容を確認してもう一度お試しください。");
  return response;
}

async function list():Promise<Entry[]> {
  return (await post("list")).json();
}

export const expressionsQuery = {
  queryKey: ["expressions"],
  queryFn: list,
};
