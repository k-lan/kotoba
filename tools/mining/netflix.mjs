import { parseSubtitles } from "../../src/features/mining/subtitles.ts";

const attributes = tag => Object.fromEntries(Array.from(tag.matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g), ([, name, a, b]) => [name, a ?? b]));
const entities = { lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", lrm: "", rlm: "", amp: "&" };
const decode = text => text.replace(/&(?:#(x?)([\da-f]+)|(\w+));/gi, (all, hex, code, name) =>
  code ? String.fromCodePoint(parseInt(code, hex ? 16 : 10)) : entities[name] ?? all);

export function parseTimedText(source) {
  if (!/<tt[\s>]/.test(source)) return parseSubtitles(source.replace(/<rt>.*?<\/rt>/gs, ""));
  const root = attributes(/<tt\s[^>]*>/.exec(source)?.[0] ?? "");
  const rate = Number(root["ttp:tickRate"]) || 1;
  const frames = Number(root["ttp:frameRate"]) || 30;
  function seconds(value = "") {
    if (/^\d+t$/.test(value)) return parseInt(value) / rate;
    const match = /^(\d+):(\d+):(\d+(?:\.\d+)?)(?::(\d+))?$/.exec(value);
    if (!match) return /^[\d.]+s$/.test(value) ? parseFloat(value) : NaN;
    const [, hours, minutes, rest, frame = 0] = match;
    return hours * 3600 + minutes * 60 + Number(rest) + frame / frames;
  }
  const silent = value => value === "text" || value === "delimiter" || value === "textContainer";
  const quiet = new Set(Array.from(source.matchAll(/<style\s[^>]*>/g), ([tag]) => attributes(tag))
    .filter(style => silent(style["tts:ruby"])).map(style => style["xml:id"]));
  const cues = [];
  for (const [, tag, body] of source.matchAll(/<p(\s[^>]*)>(.*?)<\/p>/gs)) {
    const { begin, end } = attributes(tag);
    const spans = [];
    let text = "";
    for (const [part, closing, name, rest] of body.matchAll(/<(\/?)([\w:]+)([^>]*)>|[^<]+/g)) {
      if (!name) text += spans.includes(true) ? "" : part.replace(/\s*\n\s*/g, "");
      else if (/^(?:\w+:)?br$/.test(name)) text += "\n";
      else if (closing) spans.pop();
      else if (!rest.endsWith("/")) {
        const style = attributes(rest);
        spans.push(silent(style["tts:ruby"]) || (style.style ?? "").split(/\s+/).some(id => quiet.has(id)));
      }
    }
    const cue = { start: seconds(begin), end: seconds(end), text: decode(text).trim() };
    if (cue.end > cue.start && cue.text) cues.push(cue);
  }
  return cues.sort((a, b) => a.start - b.start);
}

export function netflixFile(url) {
  const { protocol, hostname } = URL.parse(url) ?? {};
  return protocol === "https:" && /\.nflxvideo\.net$/.test(hostname);
}

export async function fetchNetflix(url, signal, get = fetch) {
  const response = await get(url, { signal, redirect: "error" });
  if (!response.ok) throw new Error("Netflix subtitles HTTP " + response.status);
  const cues = parseTimedText(await response.text());
  return { title: "Netflix", automatic: false, cues };
}
