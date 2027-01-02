import { normalize } from "./data.ts";

const grammar = new Set(`は が を に へ で と も の や か ね よ な ぞ ぜ わ さ し ば から まで より だけ しか ばかり ほど くらい ぐらい など なんて って とか では には とは でも ので のに けど けれど が ながら たり つつ とも
た だ です ます ない ぬ ん う よう たい そう そうだ ようだ みたい みたいだ べき はず て てる ている じゃ じゃない ではない である でしょう だろう でした だった だったら ました ません ましょう まし ませ まして
する した して しない しよう すれば いる いた いて いない ある あった なる なった なって くださる ください ない こと もの ところ とき の という といった この その あの どの こんな そんな んだ んです のだ のです かな よね だよ だね かも かもしれない かもしれません こうやって そうそう そうだね そうだよ そうだよね ほうがいい このまま そのまま そういえば これも それも まあまあ どこか いつか というか わかんない
お ご さん ちゃん くん さま たち 的 ら め み さ げ`.split(/\s+/));
const han = /^[\p{Script=Han}々]$/u;
const number = /^[\d〇一二三四五六七八九十百千万億第何数]+/u;
const longest = 12;

export function derivable(text: string, knows: (part: string) => boolean) {
  const value = normalize(text);
  if (grammar.has(value)) return true;
  if (value.length > 20) return false;
  const written = /[\p{Script=Han}ァ-ヺ]/u.test(text) || /\d/.test(value);
  const reached: (Set<number> | undefined)[] = [new Set([0])];
  for (let start = 0; start < value.length; start++) {
    const before = reached[start];
    if (!before) continue;
    const rest = value.slice(start);
    const steps = new Map<number, boolean>();
    const digits = rest.match(number)?.[0].length;
    if (digits) steps.set(digits, true);
    for (let size = 1; size <= Math.min(longest, rest.length); size++) {
      if (size === value.length) break;
      const part = rest.slice(0, size);
      const content = !grammar.has(part) && (written ? size > 1 || han.test(part) : size > 2) && knows(part);
      if (content || (start || written) && grammar.has(part)) steps.set(size, content && size > 1 || steps.get(size) === true);
    }
    for (const [size, firm] of steps) {
      const lone = !firm && han.test(rest.slice(0, size));
      if (lone && before.size === 1 && before.has(1)) continue;
      const next = reached[start + size] ??= new Set();
      next.add(lone ? 1 : 0);
    }
  }
  return !!reached[value.length];
}

const everyday = new Set(`どうした どうしたの どうしたん どうしたら どうしよう そうしたら でしょうか しょうか としても としては によると ことになる ことにする じゃあね
ありがとうございます ありがとうございました おめでとうございます あいつら そいつら こいつら おまえら あんたら っていうか ていうか なんでもない しかたない なんとかなる`.split(/\s+/));
const counters = /^[\d〇一二三四五六七八九十百千万億第何数]+(?:[人回年月日時分秒歳才階番個本枚度話巻匹台冊杯]|週間|[ヶか]月)?(?:目|間|か|で|も|に|は|の)?$/u;
const affixes = new Set("者人中的生家員会長部館室店屋塔学化力用後前間内外側感性型式風系級達様君産製".split(""));
const opaque = new Set(`他でもない 何様のつもり いい度胸 いい迷惑 その気 この手 その手 あの世 この世 その筋 例の 何それ 変わった 奥の手 話にならない 身も心も 腹の中 目玉焼き
御用達 お玉 お縄 お手 人並み 人でなし 人払い 頭ごなし 生易しい 用済み 旦那様 運命のいたずら`.split(/\s+/));
const verb = /[うくぐすつぬぶむる]$/;
const clearVerb = /^(?:\p{Script=Han}{2,}する|[何誰].*[なす]る|.*ます)$/u;
const idiom = /(?<![何誰])[をにが](?![なもはの])../;
const fused = /\p{Script=Han}(?![のもはがをにでとな])[ぁ-ゖ]{1,3}\p{Script=Han}/u;

export function obvious(text: string, knows: (part: string) => boolean) {
  const value = normalize(text);
  if (value.length > 2 && grammar.has(value) || everyday.has(value)) return true;
  if (!/\p{Script=Han}/u.test(text) || opaque.has(value)) return false;
  if (/^[\d〇一二三四五六七八九十百千万億第何数]+\p{Script=Han}/u.test(value) && !counters.test(value)) return [2, 3].some(size => {
    const rest = value.slice(size);
    return knows(value.slice(0, size)) && (grammar.has(rest) || affixes.has(rest) || rest.length > 1 && knows(rest));
  });
  if (verb.test(value) && !clearVerb.test(value) || idiom.test(value) || fused.test(value)) return false;
  const joined = /[\p{Script=Han}ァ-ヺー]{2}/u.test(text);
  const loans = new Set((text.match(/[ァ-ヺー]{2,}/gu) ?? []).map(normalize));
  return derivable(text, part => knows(part) &&
    (part.length > 1 ? /\p{Script=Han}/u.test(part) || loans.has(part) : !joined || affixes.has(part)));
}
