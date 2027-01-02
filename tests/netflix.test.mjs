import { test } from "node:test";
import assert from "node:assert/strict";
import { netflixFile, parseTimedText } from "../tools/mining/netflix.mjs";
import { destination, playerPage } from "../tools/desktop/policy.mjs";
import { desktopService } from "../tools/desktop/service.mjs";
import { watchManifests } from "../src/youtube/netflix.ts";

const id = "81234567";
const page = "https://www.netflix.com/watch/" + id;

test("Netflix timed text keeps lines and drops furigana, in ticks or clock time", () => {
  const source = `<?xml version="1.0"?><tt xmlns="http://www.w3.org/ns/ttml" ttp:tickRate="10000000"><head><styling>
    <style xml:id="r" tts:ruby="text"/><style xml:id="b" tts:ruby="base"/></styling></head><body><div>
    <p begin="30000000t" end="45000000t" region="x"><span style="s">行こう<br/>早く&amp;速く</span></p>
    <p xml:id="c1" begin="00:00:01.500" end="00:00:02.500"><span style="c"><span style="b">雪乃</span><span style="r">ゆきの</span></span>は来た</p>
    <p begin="50000000t" end="50000000t">消える</p><p begin="1t" end="2t"></p></div></body></tt>`;
  assert.deepEqual(parseTimedText(source), [
    { start: 1.5, end: 2.5, text: "雪乃は来た" }, { start: 3, end: 4.5, text: "行こう\n早く&速く" },
  ]);
  assert.deepEqual(parseTimedText("WEBVTT\n\n00:00:01.000 --> 00:00:02.000 line:85%\n<c.japanese><ruby>雪<rt>ゆき</rt></ruby>だ</c.japanese>\n"),
    [{ start: 1, end: 2, text: "雪だ" }]);
});

test("the manifest watcher asks for text subtitles and reports only the Japanese track", t => {
  const { parse, stringify } = JSON;
  t.after(() => Object.assign(JSON, { parse, stringify }));
  const found = [];
  watchManifests((...args) => found.push(args));
  const request = JSON.parse(JSON.stringify({ url: "/licensedManifest", params: { profiles: ["webvtt-lssdh-ios8"], showAllSubDubTracks: false } }));
  assert.deepEqual(request.params, { profiles: ["webvtt-lssdh-ios8", "imsc1.1"], showAllSubDubTracks: true });
  assert.equal(JSON.stringify({ url: "/event", params: { profiles: [] } }), '{"url":"/event","params":{"profiles":[]}}');
  const track = (language, url, extra) => ({ language, rawTrackType: "subtitles", ttDownloadables: { "imsc1.1": { urls: [{ url }] } }, ...extra });
  const answer = (...timedtexttracks) => JSON.parse(stringify({ result: { movieId: Number(id), timedtexttracks } }));
  answer(track("en", "en"), track("ja", "forced", { isForcedNarrative: true }), track("ja", "", { ttDownloadables: {} }));
  assert.deepEqual(found, []);
  answer(track("ja", "plain"), track("ja", "closed", { rawTrackType: "closedcaptions" }));
  assert.deepEqual(found, [[id, "closed"]]);
  assert.deepEqual(JSON.parse("[1]", (_, value) => value), [1]);
  assert.equal(JSON.stringify({ a: 1 }, null, 1), '{\n "a": 1\n}');
});

test("only Netflix's own player pages and subtitle servers are used", async () => {
  assert.deepEqual(playerPage(page + "?trackId=1"), { site: "netflix", id });
  assert.equal(playerPage("https://www.netflix.com.example.org/watch/" + id), undefined);
  assert.equal(destination("netflix.com/watch/" + id), page);
  for (const url of ["http://a.nflxvideo.net/", "https://nflxvideo.net.example.org/", "https://example.org/?.nflxvideo.net", "file:///etc/hosts", undefined])
    assert.ok(!netflixFile(url), url);
  assert.ok(netflixFile("https://ipv4-c001.1.oca.nflxvideo.net/?o=1"));
  const app = desktopService({});
  assert.ok((await app.fromPlayer(page, { kind: "captions", id, url: "https://example.org/" })).error);
  assert.ok((await app.fromPlayer(page, { kind: "subtitles", id, action: "load" })).error);
});
