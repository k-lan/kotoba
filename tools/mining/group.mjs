const terminal = /[。！？!?]$/u;
const response = /^(?:うん|ううん|はい|そうだね|そうなんだ|なるほど|ええ|いや)[、,。！？!?]?$/u;
const joined = /^(?:って|と(?:言|思|聞)|たんだ|んです|んだ|ます|ました|ません|からです|[をがはもにでねよぞなっゃゅょぁぃぅぇぉ、。！？!?」』])/u;

function gap(words, i) {
  return Math.round((words[i].start - words[i - 1].end) * 1000);
}

function turn(words, i) {
  const a = words[i - 1].speaker;
  const b = words[i].speaker;
  return a != null && b != null && a !== b || gap(words, i) >= 1300;
}

export async function suggestBreaks(words, request, signal, progress) {
  const hints = new Set();
  let from = 0;
  while (from < words.length) {
    signal.throwIfAborted();
    let to = Math.min(from + 320, words.length);
    if (to < words.length) {
      for (let i = to; i > from + 210; i--) {
        if (turn(words, i) || terminal.test(words[i - 1].text)) {
          to = i;
          break;
        }
      }
    }
    const parts = words.slice(from, to).map(({ text }, j) => {
      const i = from + j;
      return (j === 0 ? "" : turn(words, i) ? "|" : gap(words, i) >= 300 ? "~" : "") + text;
    });
    progress(Math.floor(100 * from / words.length));
    const ends = await request(parts, signal);
    if (!Array.isArray(ends) || ends.at(-1) !== parts.length ||
      ends.some((n, i) => !Number.isInteger(n) || n <= (ends[i - 1] ?? 0)))
      throw new Error("Invalid sentence boundaries");
    for (const n of ends.slice(0, -1)) hints.add(from + n);
    from = to;
  }
  return hints;
}

function boundaries(words, hints) {
  const text = words.map(w => w.text).join("");
  const tokens = new Intl.Segmenter("ja", { granularity: "word" }).segment(text);
  const starts = new Set(Array.from(tokens, part => part.index));
  let offset = 0;
  let depth = 0;
  let last = 0;
  return words.map((w, k) => {
    const i = k + 1;
    offset += w.text.length;
    for (const c of w.text) {
      if ("「『（".includes(c)) depth++;
      if ("」』）".includes(c)) depth = Math.max(0, depth - 1);
    }
    if (i === words.length || turn(words, i)) {
      depth = 0;
      last = offset;
      return { required: true, cost: 0 };
    }
    const left = text.slice(Math.max(last, offset - 14), offset);
    const right = text.slice(offset, offset + 6);
    const pause = gap(words, i);
    const quote = /^(?:って|と(?:言|思|聞))/.test(right);
    if (!depth && !quote && (terminal.test(left) || pause >= 270 && response.test(left))) {
      last = offset;
      return { required: true, cost: 0 };
    }
    let cost = hints.has(i) ? -4 : 8;
    if (pause >= 650) cost -= 9;
    else if (pause >= 300) cost -= 3;
    if (/[、，,]$/.test(left)) cost -= 2;
    if (/(?:です|ます|だよね|だよ|だね|だな|でした|ました|ません|なんだ|だった|だろう)$/.test(left)) cost -= 6;
    if (/(?:けど|ので|のに|て|ながら|たら|れば|から|って|という|とか|たり|けれども)[、,]?$/.test(left) && pause < 600) cost += 8;
    if (depth || joined.test(right) || !starts.has(offset)) cost += 18;
    if (quote || /[「『（]$/.test(left)) cost += 25;
    return { cost, required: false };
  });
}

export function groupWords(words, duration, hints = new Set()) {
  if (!Number.isFinite(duration) || !words.length || words.some((w, i) =>
    typeof w.text !== "string" || !w.text || !Number.isFinite(w.start) || !Number.isFinite(w.end) ||
    w.start < 0 || w.start >= duration || w.end <= w.start || w.end - w.start > 60 ||
    i && w.start < words[i - 1].start)) throw new Error("Invalid timed transcript");
  const edges = boundaries(words, hints);
  const best = [0];
  const previous = [];
  for (let end = 1; end <= words.length; end++) {
    let length = 0;
    best[end] = Infinity;
    for (let start = end - 1; start >= 0; start--) {
      length += words[start].text.length;
      const span = words[end - 1].end - words[start].start;
      if (start < end - 1 && (span > 10 || length > 60)) break;
      const penalty = Math.max(0, span - 6.5) ** 2 + Math.max(0, length - 35) ** 2 / 24;
      const tiny = length < 4 && !edges[end - 1].required && !response.test(words[start].text);
      const cost = best[start] + edges[end - 1].cost + penalty + (tiny ? 6 : 0);
      if (cost < best[end]) {
        previous[end] = start;
        best[end] = cost;
      }
      if (!start || edges[start - 1].required) break;
    }
  }
  const cues = [];
  for (let end = words.length; end > 0; end = previous[end]) {
    const selected = words.slice(previous[end], end);
    cues.push({
      start: selected[0].start, end: Math.max(...selected.map(w => w.end)),
      text: selected.map(w => w.text).join(""),
    });
  }
  cues.reverse();
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const next = cues[i + 1];
    if (i === 0) cue.start = Math.max(0, cue.start - 0.12);
    if (!next) cue.end = Math.min(duration, cue.end + 0.16);
    else {
      const middle = (cue.end + next.start) / 2;
      cue.end = Math.min(cue.end + 0.16, middle, next.end - 0.01);
      next.start = Math.max(next.start - 0.12, cue.end);
    }
    if (cue.end <= cue.start || cue.end > duration || cue.end - cue.start > 60)
      throw new Error("Invalid subtitle boundaries");
  }
  return cues;
}
