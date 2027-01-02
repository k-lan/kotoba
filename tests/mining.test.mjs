import { test } from "node:test";
import assert from "node:assert/strict";
import { groupCue, locate, markLine, recentClip, targetChoices, timing, unknownWords, validate } from "../src/features/mining/model.ts";
import { parseSubtitles, readSubtitles, synchronize } from "../src/features/mining/subtitles.ts";
import { splitter } from "./splitter.mjs";
import { preferred } from "../src/features/mining/local.ts";

const split = splitter();

test("SRT and WebVTT preserve multiline Japanese and sort by start time", async () => {
  const source = "\uFEFFWEBVTT\r\n\r\nlate\r\n00:03.100 --> 00:04.250 align:start\r\n次\r\n\r\n" +
    "2\r\n00:00:01,120 --> 00:00:02,000\r\n<i>音</i>と\r\n絵\r\n";
  assert.deepEqual(await readSubtitles(new File([source], "video.vtt")), [
    { start: 1.12, end: 2, text: "音と\n絵" }, { start: 3.1, end: 4.25, text: "次" },
  ]);
  assert.throws(() => parseSubtitles("00:00:02 --> 00:00:01\n逆\n\n00:60:90 --> 00:61:02\n無効"));
});

test("ASS ignores styles, honors centiseconds and retains commas", () => {
  const cues = parseSubtitles("[Events]\nDialogue: 0,1:02:03.40,1:02:05.05,Default,,0,0,0,,{\\i1}朝,昼\\N夜");
  assert.deepEqual(cues, [{ start: 3723.4, end: 3725.05, text: "朝,昼\n夜" }]);
});

test("the displayed and captured intervals use the same offset without cumulative drift", () => {
  const lines = [{ start: 1, end: 3, text: "朝" }, { start: 4, end: 6, text: "昼" }];
  const early = synchronize(lines, -2, 5);
  assert.deepEqual(timing(early[0], 5, 2), { start: 0, end: 1, frame: 0.5 });
  const late = synchronize(lines, 1, 3);
  assert.deepEqual(late, [{ start: 2, end: 3, text: "朝" }]);
  assert.deepEqual(timing(late[0], 3, 2.25), { start: 2, end: 3, frame: 2.25 });
  assert.equal(timing(late[0], 3, 2.98).frame, 2.5);
  for (const [start, end, frame] of [[-1,2,1], [0,61,5], [5,4,5], [3,4,4], [0,2,NaN], [99,101,99]]) {
    assert.throws(() => validate({ start, end, frame }, 100));
  }
});

test("line grouping extends a contiguous range, trims its ends, stops at five lines and joins the clip", () => {
  const start = markLine(undefined, 4).group;
  assert.deepEqual(start, { anchor: 4, from: 4, to: 4 });
  assert.equal(markLine(start, 4).group, undefined);
  const wide = markLine(start, 6).group;
  assert.deepEqual(wide, { anchor: 4, from: 4, to: 6 });
  assert.deepEqual(markLine(wide, 3).group, { anchor: 4, from: 3, to: 6 });
  assert.deepEqual(markLine(wide, 5).group, { anchor: 4, from: 4, to: 5 });
  assert.deepEqual(markLine(wide, 6).group, { anchor: 4, from: 4, to: 5 });
  assert.deepEqual(markLine(wide, 4).group, { anchor: 5, from: 5, to: 6 });
  assert.deepEqual(markLine(wide, 9), { group: wide, capped: true });
  assert.equal(markLine(wide, 8).capped, false);
  assert.deepEqual(markLine(start, -1), { group: start, capped: false });
  const cues = [{ start: 0, end: 2, text: "朝 " }, { start: 2, end: 3, text: "昼" }, { start: 4, end: 6, text: "夜" }];
  assert.deepEqual(groupCue(cues, { anchor: 0, from: 0, to: 1 }), { start: 0, end: 3, text: "朝\n昼" });
  assert.equal(groupCue(cues, { anchor: 7, from: 7, to: 8 }), undefined);
});

test("prefer Japanese dialogue over dubs, commentary and signs, then untagged text", () => {
  const track = (index, language, title, codec = "ass") => ({ index, language, title, codec });
  const english = track(0, "eng", "Dialogue");
  assert.equal(preferred([english, track(1, "jpn", "Commentary"), track(2, "jpn", "Stereo")], true), "2");
  assert.equal(preferred([english], false), "");
  assert.equal(preferred([english, track(1, "jpn", "Signs & Songs"), track(2, "", "SRT", "subrip")], false), "2");
  assert.equal(preferred([track(1, "", "ASS"), track(2, "", "SRT", "subrip")], false), "2");
});

test("underline Japanese missing from vocabulary or marked unknown, respecting compounds and readings", async () => {
  const { annotator } = await import("../src/features/vocabulary/annotate.ts");
  const annotate = annotator([
    { word: "高校生活", reading: "こうこうせいかつ", status: "KNOWN" },
    { word: "犬", reading: "イヌ", status: "IGNORED" },
    { word: "猫", reading: "ねこ", status: "UNKNOWN" },
  ]);
  const text = "高校生活、いぬ。猫！傘 2026";
  const tokens = annotate(await split(text));
  assert.equal(tokens.map(t => t.text).join(""), text);
  assert.deepEqual(tokens.filter(t => t.unknown).map(t => t.text), ["猫", "傘"]);
});

test("unknown words that no common entry covers are marked rare", async () => {
  const { annotator } = await import("../src/features/vocabulary/annotate.ts");
  const { commonTerms } = await import("../src/features/vocabulary/common.ts");
  const text = "会話の内容を文字起こしして食べました。";
  const tokens = await split(text);
  const words = [{ word: "会話", reading: "かいわ", status: "KNOWN" }, { word: "起業家精神", reading: "", status: "KNOWN" }];
  const common = new Set(await commonTerms());
  const parts = annotator(words, common)(tokens);
  const unknown = parts.filter(part => part.unknown);
  assert.deepEqual(unknown.filter(part => part.rare).map(part => part.text), ["文字起こし"]);
  assert.ok(unknown.some(part => part.text === "内容") && unknown.some(part => part.lemma === "食べる"));
  assert.ok(!parts[0].unknown && !parts[0].rare);
  assert.ok(annotator(words)(tokens).every(part => !part.rare));
  assert.equal(annotator([{ word: "文字起こし", reading: "", status: "KNOWN" }], common)(tokens).some(part => part.rare), false);
});

test("navigation keeps both neighbors during gaps and restores overlapping dialogue", () => {
  const lines = [{ start: 2, end: 6 }, { start: 3, end: 4 }, { start: 15, end: 18 }];
  assert.equal(locate(lines, 3.5).current, 1);
  assert.equal(locate(lines, 4).current, 0);
  assert.deepEqual(locate(lines, 12), { current: -1, previous: 1, next: 2 });
  assert.deepEqual(recentClip(12, 18), { start: 7, end: 12, text: "" });
  assert.equal(recentClip(3, 18).end, 3);
  assert.equal(recentClip(0, 2).end, 2);
});

test("mining lookups resolve stems locally and return no guesses for missing terms", async () => {
  const { findEntry } = await import("../src/features/mining/dictionary.ts");
  const load = async () => ({words: {"食べる":["たべる","to eat"],"読む":["よむ","to read"],"料理":["りょうり","cooking"]}});
  assert.deepEqual(await findEntry("料理", load), {spelling:"料理", reading:"りょうり", meaning:"cooking"});
  assert.equal((await findEntry("食べ", load)).spelling, "食べる");
  assert.equal((await findEntry("読ん", load)).reading, "よむ");
  assert.equal(await findEntry("ふがふが", load), null);
  assert.equal(await findEntry("constructor", load), null);
});

test("every whole phrase the splitter finds has a meaning in the pop-up", async () => {
  const { findEntry } = await import("../src/features/mining/dictionary.ts");
  const { findWord } = await import("../src/features/vocabulary/lexicon.ts");
  const load = async () => ({ words: { "料理": ["りょうり", "cooking"] } });
  const [, phrase] = await split("また何もなかったみたいに接してくれるのかな…");
  assert.deepEqual(phrase, { text: "何もなかった", word: true, lemma: "何もない" });
  assert.match((await findEntry(phrase.lemma, load, findWord)).meaning, /nothing/);
  for (const term of ["その日", "ご覧の通り", "ギーク"]) assert.ok((await findEntry(term, load, findWord)).meaning, term);
  assert.equal((await findEntry("料理", load, findWord)).meaning, "cooking");
  assert.equal(await findEntry("澤村", load, findWord), null);
});

test("words clear from known parts stay quiet while idioms, names and unknown parts are coloured", async () => {
  const { annotator } = await import("../src/features/vocabulary/annotate.ts");
  const words = ["何", "誰", "子", "人", "普通", "魔法", "学校", "今", "一般", "市民", "手", "出す", "目", "見える", "見", "取り", "扱う", "奥", "脳", "みそ", "シナ", "リオ", "成"]
    .map(word => ({ word, reading: "", status: "KNOWN" }));
  const coloured = (text, known = words) => annotator(known)([{ text, word: true }])[0].unknown;
  for (const text of ["何もない", "何を", "誰も", "あの子", "普通に", "魔法学校", "今まで", "一般市民", "三人"]) assert.equal(coloured(text), false, text);
  for (const text of ["手を出す", "目に見える", "取り扱う", "奥の手", "脳みそ", "シナリオ", "成す", "魔法使い"]) assert.equal(coloured(text), true, text);
  assert.equal(coloured("魔法学校", []), true);
  assert.equal(coloured("何もない", [...words, { word: "何もない", reading: "", status: "UNKNOWN" }]), true);
  assert.deepEqual(annotator(words)([{ text: "何もなかった", lemma: "何もない", word: true }])[0], { text: "何もなかった", lemma: "何もない", unknown: false });
});

test("caption noise and explicit exclusions stay quiet without hiding real vocabulary", async () => {
  const { annotator } = await import("../src/features/vocabulary/annotate.ts");
  const annotate = annotator([{ word:"雑音", reading:"", status:"UNKNOWN",choice:"exclude" }]);
  const text = "（拍手）えーと、うーん…あああ！雑音。雨、犬、ドキドキ。";
  const parts = annotate(await split(text));
  assert.equal(parts.map(p => p.text).join(""),text);
  assert.deepEqual(parts.filter(p => p.unknown).map(p => p.text),["雨","犬","ドキドキ"]);
});

test("conjugated forms use a dictionary verb for selection and knowledge without consuming the next word", async () => {
  const { annotator } = await import("../src/features/vocabulary/annotate.ts");
  const known = { word:"致す", reading:"いたす", status:"KNOWN" };
  const segment = async (text, words = [known, {word:"致",reading:"",status:"UNKNOWN"}]) => annotator(words)(await split(text));
  const parts = await segment("致します本日は");
  assert.deepEqual(parts[0],{ text:"致します", lemma:"致す", unknown:false });
  assert.equal(parts.slice(1).map(part => part.text).join(""),"本日は");
  assert.equal((await segment("いたしました"))[0].unknown,false);
  assert.equal((await segment("致します",[{ ...known, status:"UNKNOWN" }]))[0].unknown,true);
  assert.equal((await segment("致します",[{ ...known, choice:"exclude" }]))[0].unknown,false);
  for (const [text,lemma] of [["書きませんでした","書く"],["食べちゃった","食べる"],["来ます","来る"],
    ["しましょう","する"],["おっしゃいます","おっしゃる"],["泳がなきゃ","泳ぐ"]]) {
    assert.partialDeepStrictEqual((await segment(text+"。"))[0],{text,lemma,unknown:true});
    assert.equal((await segment(text+"。",[{word:lemma,reading:"",status:"KNOWN"}]))[0].unknown,false);
  }
  assert.equal((await segment("致、します"))[0].lemma,undefined);
});

test("basic grammar and phrases built only from known kana words stay quiet while unfamiliar ones are coloured", async () => {
  const { annotator } = await import("../src/features/vocabulary/annotate.ts");
  const entry = word => ({ word, reading:"", status:"KNOWN" });
  const parts = await split("雨かもしれない");
  assert.equal(parts.map(part => part.text).join("/"),"雨/かもしれない");
  assert.equal(annotator([entry("雨")])(parts)[1].unknown,false);
  assert.equal(annotator([])([{ text:"がさつく", word:true }])[0].unknown,true);
  assert.equal(annotator([{ ...entry("かもしれない"), status:"UNKNOWN" }])(parts)[1].unknown,true);
  assert.equal(annotator(["雨", "かも", "し", "れ", "ない"].map(entry))(parts)[1].unknown,false);
});

test("speaker labels and reading notes keep character names whole in every line", async () => {
  const { findNames } = await import("../src/features/mining/names.ts");
  const { annotator } = await import("../src/features/vocabulary/annotate.ts");
  const { createSplitter } = await import("../src/features/vocabulary/split.ts");
  const lines = ["（雪乃丞）おはよう", "（水篠雪乃丞(みずしのゆきのじょう)）うん", "水篠(みずしの)さんは？", "（詩織君）はい", "（料理研副部長）始めます", "雪乃丞が来た", "音楽(おんがく)を聞く"];
  const names = findNames(lines);
  assert.deepEqual(names, ["水篠", "詩織", "雪乃丞", "音楽"].sort());
  const read = createSplitter({});
  const [first, , noted, , , plain, song] = await read(lines, names);
  assert.deepEqual(first.map(token => token.text), ["（", "雪乃丞", "）", "おはよう"]);
  assert.deepEqual(noted[0], { text: "水篠(みずしの)", word: false, lemma: "水篠" });
  assert.equal(plain[0].text, "雪乃丞");
  assert.deepEqual(song[0], { text: "音楽(おんがく)", word: true, lemma: "音楽" });
  assert.equal(annotator([])(first)[1].unknown, false);
});

test("subtitle entities for text direction never reach the caption", () => {
  assert.equal(parseSubtitles("1\n00:00:01,000 --> 00:00:02,000\n&lrm;雨&nbsp;だ&rlm;").at(0).text, "雨 だ");
});

test("subtitle batches are unique, ordered and bounded", async () => {
  const { batches } = await import("../src/features/mining/split.ts");
  const texts = Array.from({ length: 95 }, (_, i) => "行" + i);
  assert.deepEqual(batches([...texts, texts[0], ""]).map(group => group.length), [40, 40, 15]);
  assert.deepEqual(batches(texts).flat(), texts);
});

test("only Japanese subtitle tracks are checked online", async () => {
  const { japanese } = await import("../src/features/mining/split.ts");
  assert.equal(japanese(["おはよう", "行くぞ"]), true);
  assert.equal(japanese(["Good morning, everyone.", "おはよう"]), true);
  for (const texts of [[], ["Good morning"], ["你好，我们走吧"], ["안녕하세요"], ["This is the word 花見 (はな) in a very long English explanation of it"]])
    assert.equal(japanese(texts), false);
});

test("a marked word changes before the save and only a failed one is put back", async () => {
  const { QueryClient } = await import("@tanstack/react-query");
  const { previewMark } = await import("../src/features/vocabulary/queries.ts");
  const { indexWords, wordsQuery } = await import("../src/features/vocabulary/data.ts");
  const { progressQuery, summarize } = await import("../src/features/vocabulary/learning.ts");
  const { captionWords } = await import("../src/features/vocabulary/coverage.ts");
  const { annotator } = await import("../src/features/vocabulary/annotate.ts");
  const client = new QueryClient();
  client.setQueryData(wordsQuery.queryKey, indexWords([
    { id: "cat", word: "猫", reading: "ねこ", status: "UNKNOWN", marked: 1 },
    { id: "raw", word: "生", reading: "なま", status: "UNKNOWN" },
    { id: "life", word: "生", reading: "せい", status: "UNKNOWN" },
  ]));
  const score = { id: "cat", total: 5, last: 1, lapses: 2, recent: 5, misses: 2, hard: 0, assisted: 0, listeningDays: 0, latency: null };
  client.setQueryData(progressQuery.queryKey, summarize({ reviews: [score] }));
  const tokens = [{ text: "猫", word: true }, { text: "と", word: false }, { text: "傘", word: true }];
  const green = () => annotator(captionWords(client.getQueryData(wordsQuery.queryKey).words, client.getQueryData(progressQuery.queryKey)))(tokens)
    .filter(part => part.unknown).map(part => part.text);
  const mark = (word, status, reading = "") => previewMark(client, { word, reading, status });

  mark("猫", "UNKNOWN");
  assert.deepEqual(green(), ["猫", "傘"]);
  const undoCat = mark("猫", "KNOWN");
  assert.deepEqual(green(), ["傘"]);
  const undoUmbrella = mark("傘", "KNOWN");
  assert.deepEqual(green(), []);
  undoCat();
  assert.deepEqual(green(), ["猫"]);
  undoUmbrella();
  assert.deepEqual(green(), ["猫", "傘"]);
  mark("傘", "IGNORED");
  assert.deepEqual(green(), ["猫"]);
  assert.equal(mark("生", "KNOWN"), undefined);
  mark("生", "KNOWN", "なま");
  const raw = client.getQueryData(wordsQuery.queryKey).words.filter(word => word.word === "生");
  assert.deepEqual(raw.map(word => word.status), ["KNOWN", "UNKNOWN"]);
});

test("a card without a chosen word uses the line's unknown words", () => {
  const cue = { start: 0, end: 1, text: "出てきた用語について\nAIが解説" };
  const parts = [
    [{ text: "出てきた", unknown: false, lemma: "出る" }, { text: "用語", unknown: true }],
    [{ text: "確かめた", unknown: true, lemma: "確かめる" }, { text: "用語", unknown: true }],
  ];
  assert.deepEqual(unknownWords(parts), ["用語", "確かめる"]);
  const choices = (target, unknown) => targetChoices({ cue, target, unknown });
  assert.deepEqual(choices("", ["用語"]), ["用語"]);
  assert.deepEqual(choices("", ["用語", "解説"]), ["用語", "解説"]);
  assert.deepEqual(choices("解説", ["用語"]), ["解説"]);
  assert.deepEqual(choices(cue.text, ["用語"]), ["用語"]);
  assert.deepEqual(choices(cue.text, []), [cue.text]);
  assert.deepEqual(choices("", undefined), []);
});
