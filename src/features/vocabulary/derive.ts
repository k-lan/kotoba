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
