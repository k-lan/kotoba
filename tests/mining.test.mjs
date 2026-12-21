import { test } from "node:test";
import assert from "node:assert/strict";
import { groupCue, locate, markLine, recentClip, timing, validate } from "../src/features/mining/model.ts";
import { parseSubtitles, readSubtitles, synchronize } from "../src/features/mining/subtitles.ts";
import { preferred } from "../src/features/mining/local.ts";
import { allowed } from "../tools/mining/server.mjs";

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

test("local media requests require the local peer, matching origin and custom header", () => {
  const headers = { host: "localhost:5173", origin: "http://localhost:5173", "x-kotoba": "mining" };
  const req = { headers, method: "POST", socket: { remoteAddress: "::1" } };
  assert.ok(allowed(req));
  assert.ok(!allowed({ ...req, socket: { remoteAddress: "192.0.2.1" } }));
  assert.ok(!allowed({ ...req, method: "GET" }));
  for (const change of [{ origin: "http://localhost:3000" }, { "x-kotoba": "" },
    { host: "example.org", origin: "http://example.org" }])
    assert.ok(!allowed({ ...req, headers: { ...headers, ...change } }));
});

test("underline Japanese missing from vocabulary or marked unknown, respecting compounds and readings", async () => {
  const { annotator } = await import("../src/features/vocabulary/annotate.ts");
  const annotate = annotator([
    { word: "高校生活", reading: "こうこうせいかつ", status: "KNOWN" },
    { word: "犬", reading: "イヌ", status: "IGNORED" },
    { word: "猫", reading: "ねこ", status: "UNKNOWN" },
  ]);
  const text = "高校生活、いぬ。猫！傘 2026";
  const tokens = annotate(text);
  assert.equal(tokens.map(t => t.text).join(""), text);
  assert.deepEqual(tokens.filter(t => t.unknown).map(t => t.text), ["猫", "傘"]);
});

test("the hosted helper accepts only the configured origin and local endpoint", () => {
  const site = "https://example.org";
  const headers = { host: "127.0.0.1:47183", origin: site, "x-kotoba": "mining" };
  const req = { headers, method: "POST", socket: { remoteAddress: "127.0.0.1" } };
  assert.ok(allowed(req, site));
  assert.ok(allowed({ ...req, method: "OPTIONS" }, site));
  assert.ok(!allowed(req, "https://other.example.org"));
  assert.ok(!allowed({ ...req, headers: { ...headers, host: "localhost:5173" } }, site));
  assert.ok(!allowed(req));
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

test("caption noise and explicit exclusions stay quiet without hiding real vocabulary", async () => {
  const { annotator } = await import("../src/features/vocabulary/annotate.ts");
  const annotate = annotator([{ word:"雑音", reading:"", status:"UNKNOWN",choice:"exclude" }]);
  const text = "（拍手）えーと、うーん…あああ！雑音。雨、犬、ドキドキ。";
  const parts = annotate(text);
  assert.equal(parts.map(p => p.text).join(""),text);
  assert.deepEqual(parts.filter(p => p.unknown).map(p => p.text),["雨","犬","ドキドキ"]);
});

test("polite forms use a dictionary verb for selection and knowledge without consuming the next word", async () => {
  const { annotator } = await import("../src/features/vocabulary/annotate.ts");
  const { politeStem } = await import("../tools/dictionary.mjs");
  const verbs = [
    ["致す","v5s"], ["いたす","v5s"], ["書く","v5k"], ["食べる","v1"],
    ["来る","vk"], ["する","vs-i"], ["おっしゃる","v5aru"], ["泳ぐ","v5g"],
  ];
  const stems = Object.fromEntries(verbs.map(([word, tag]) => [politeStem(word,[tag]),word]));
  const known = { word:"致す", reading:"いたす", status:"KNOWN" };
  const segment = annotator([known, {word:"致",reading:"",status:"UNKNOWN"}], stems);
  const parts = segment("致します本日は");
  assert.deepEqual(parts[0],{ text:"致します", lemma:"致す", unknown:false });
  assert.equal(parts.slice(1).map(part => part.text).join(""),"本日は");
  assert.equal(segment("いたしました")[0].unknown,false);
  assert.equal(annotator([{ ...known, status:"UNKNOWN" }], stems)("致します")[0].unknown,true);
  assert.equal(annotator([{ ...known, choice:"exclude" }], stems)("致します")[0].unknown,false);
  for (const [text,lemma] of [["書きませんでした","書く"],["食べました","食べる"],["来ます","来る"],
    ["しましょう","する"],["おっしゃいます","おっしゃる"],["泳ぎません","泳ぐ"]]) {
    assert.deepEqual(segment(text+"。")[0],{text,lemma,unknown:true});
  }
  assert.equal(segment("致、します")[0].lemma,undefined);
  assert.equal(segment("致し ます")[0].lemma,undefined);
});
