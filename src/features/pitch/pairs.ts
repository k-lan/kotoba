import type { PitchHistory } from "../../contracts.ts";

type Row = [slug: string, reading: string, flat: string, flatMeaning: string, drop: number, word: string, meaning: string];
export type Choice = { word: string; meaning: string; drop: number; clip: string };
export type Pair = { reading: string; choices: [Choice, Choice] };
export type Question = { pair: Pair; asked: Choice; other: Choice };

const tofugu: Row[] = [
  ["ame", "あめ", "飴", "candy", 1, "雨", "rain"],
  ["engi", "えんぎ", "縁起", "omen, luck", 1, "演技", "acting"],
  ["ou", "おう", "追う", "to chase", 1, "王", "king"],
  ["kaeru", "かえる", "代える", "to substitute", 1, "帰る", "to go home"],
  ["kami", "かみ", "紙", "paper", 1, "神", "god"],
  ["kankoku", "かんこく", "勧告", "official advice", 1, "韓国", "South Korea"],
  ["kigen", "きげん", "機嫌", "mood", 1, "期限", "deadline"],
  ["kyuuryou", "きゅうりょう", "丘陵", "hills", 1, "給料", "salary"],
  ["kiru", "きる", "着る", "to wear", 1, "切る", "to cut"],
  ["keifu", "けいふ", "系譜", "genealogy", 1, "継父", "stepfather"],
  ["saku", "さく", "咲く", "to bloom", 1, "裂く", "to tear"],
  ["shouka", "しょうか", "消化", "digestion", 1, "唱歌", "singing, school song"],
  ["shougai", "しょうがい", "障害", "obstacle, disability", 1, "生涯", "lifetime"],
  ["shiru", "しる", "知る", "to know", 1, "汁", "soup, juice"],
  ["shintou", "しんとう", "浸透", "permeation", 1, "神道", "Shinto"],
  ["suishou", "すいしょう", "推奨", "recommendation", 1, "水晶", "crystal"],
  ["sentou", "せんとう", "戦闘", "battle", 1, "銭湯", "public bath"],
  ["taishou", "たいしょう", "対象", "target", 1, "大将", "general, boss"],
  ["tsutsumi", "つつみ", "包み", "package", 1, "堤", "embankment"],
  ["tsuru", "つる", "釣る", "to fish", 1, "鶴", "crane"],
  ["ten", "てん", "点", "point", 1, "天", "sky, heaven"],
  ["toku", "とく", "得", "profit, benefit", 1, "解く", "to solve"],
  ["haku", "はく", "履く", "to wear on the feet", 1, "伯", "count, earl"],
];
const kanjialive: Row[] = [
  ["ishi", "いし", "石", "stone", 1, "意思", "intention"],
  ["ima", "いま", "居間", "living room", 1, "今", "now"],
  ["iru", "いる", "居る", "to be, to exist", 1, "射る", "to shoot an arrow"],
  ["umu", "うむ", "産む", "to give birth", 1, "有無", "existence or absence"],
  ["oku", "おく", "置く", "to put", 1, "奥", "inner part, depths"],
  ["kau", "かう", "買う", "to buy", 1, "飼う", "to keep an animal"],
  ["kaeru", "かえる", "換える", "to exchange", 1, "帰る", "to go home"],
  ["kaku", "かく", "格", "status, rank", 1, "書く", "to write"],
  ["kami", "かみ", "髪", "hair", 1, "神", "god"],
  ["kigen", "きげん", "機嫌", "mood", 1, "紀元", "era, epoch"],
  ["kiru", "きる", "着る", "to wear", 1, "切る", "to cut"],
  ["jishin", "じしん", "地震", "earthquake", 1, "自身", "oneself"],
  ["sumi", "すみ", "炭", "charcoal", 1, "隅", "corner"],
  ["denki", "でんき", "伝記", "biography", 1, "電気", "electricity"],
  ["toku", "とく", "徳", "virtue", 1, "解く", "to solve"],
  ["naru", "なる", "鳴る", "to ring, to sound", 1, "成る", "to become"],
  ["haru", "はる", "張る", "to stretch", 1, "春", "spring"],
  ["makasu", "まかす", "負かす", "to defeat", 2, "任す", "to entrust"],
  ["meishi", "めいし", "名刺", "business card", 1, "名士", "notable person"],
  ["yoru", "よる", "寄る", "to stop by", 1, "夜", "night"],
];

const build = (folder: string, rows: Row[]) => rows.map(([slug, reading, flat, flatMeaning, drop, word, meaning]): Pair => ({
  reading,
  choices: [
    { word: flat, meaning: flatMeaning, drop: 0, clip: `pairs/${folder}/${slug}-0.mp3` },
    { word, meaning, drop, clip: `pairs/${folder}/${slug}-${drop}.mp3` },
  ],
}));

export const pairs = [...build("tofugu", tofugu), ...build("kanjialive", kanjialive)];

const pick = <T>(items: T[], random: () => number) => items[Math.floor(random() * items.length)];
const gap = 6;
const missedShare = 0.4;

export function nextQuestion(all: Pair[], history: PitchHistory["last"], skipped: ReadonlySet<string>, asked: string[], random = Math.random): Question | undefined {
  const usable = all.filter(({ choices }) => choices.every(({ clip }) => !skipped.has(clip)));
  const last = new Map(history.map((item) => [item.clip, item]));
  const recent = new Set(asked.slice(-gap).flatMap((clip) => all.filter(({ choices }) => choices.some((choice) => choice.clip === clip)).map(({ reading }) => reading)));
  const rested = usable.filter(({ reading }) => !recent.has(reading));
  const open = rested.length ? rested : usable;
  const missed = open.filter(({ choices }) => choices.some(({ clip }) => last.get(clip)?.correct === 0));
  const heard = ({ choices }: Pair) => Math.max(...choices.map(({ clip }) => last.get(clip)?.at ?? 0));
  const oldest = open.toSorted((a, b) => heard(a) - heard(b)).slice(0, Math.max(3, Math.ceil(open.length / 3)));
  const pair = pick(missed.length && random() < missedShare ? missed : oldest, random);
  if (!pair) return;
  const [first, second] = pair.choices;
  return random() < 0.5 ? { pair, asked: first, other: second } : { pair, asked: second, other: first };
}
