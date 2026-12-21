const terminal = /[。！？!?]$/u;
const response = /^(?:うん|ううん|はい|そうだね|そうなんだ|そうそう|なるほど|へえ+|へー+|ええ|いや|もちろん)[、,。！？!?]?$/u;
const joined = /^(?:って|と(?:言|思|聞)|たんだ|んです|んだ|ます|ました|ません|からです|けど|けれど|の[、。]|[をがはもにでねよぞなっゃゅょぁぃぅぇぉ、。！？!?」』])/u;

function gap(words, i) {
  return Math.round((words[i].start - words[i - 1].end) * 1000);
}

function turn(words, i) {
  const a = words[i - 1].speaker;
  const b = words[i].speaker;
  return a != null && b != null && a !== b || gap(words, i) >= 1300;
}

function tokenStarts(text) {
  const segments = new Intl.Segmenter("ja", { granularity: "word" }).segment(text);
  return new Set(Array.from(segments, part => part.index));
}

function alignPunctuation(words) {
  const aligned = words.slice();
  for (let i = 1; i < words.length; i++) {
    const word = words[i];
    const prefix = word.text.match(/^[。！？、，!?]+(?=[^。！？、，!?」』）\s])/u)?.[0];
    if (!prefix) continue;
    const prev = aligned[i - 1];
    aligned[i - 1] = { ...prev, text: prev.text + prefix };
    aligned[i] = { ...word, text: word.text.slice(prefix.length) };
  }
  return aligned;
}

function fragments(words) {
  const tokens = tokenStarts(words.map(w => w.text).join(""));
  const parts = [];
  let start = 0;
  let offset = 0;
  let text = "";
  for (const [i, word] of words.entries()) {
    if (i && (turn(words, i) || gap(words, i) >= 200 || /[、，,。！？!?]$/.test(text) ||
      text.length >= 3 && tokens.has(offset) || text.length + word.text.length > 120)) {
      parts.push({ start, text });
      start = i;
      text = "";
    }
    text += word.text;
    offset += word.text.length;
  }
  if (text) parts.push({ start, text });
  return parts;
}

function needsGrouping(words, start, stop) {
  let length = 0;
  let since = words[start].start;
  for (let i = start; i < stop; i++) {
    const w = words[i];
    length += w.text.length;
    if (length > 24 || w.end - since > 5.5) return true;
    if (terminal.test(w.text) || i + 1 < words.length && turn(words, i + 1)) {
      length = 0;
      since = words[i + 1]?.start;
    } else if (i + 1 < stop && gap(words, i + 1) >= 400) return true;
  }
  return length > 0;
}

export async function suggestBreaks(words, request, signal, progress) {
  words = alignPunctuation(words);
  const hints = new Set();
  const compact = fragments(words);
  let from = 0;
  while (from < compact.length) {
    signal.throwIfAborted();
    let to = from;
    let size = 0;
    let last = from;
    while (to < compact.length && to - from < 320 && size + compact[to].text.length < 2400) {
      size += compact[to].text.length + 1;
      to++;
      if (terminal.test(compact[to - 1].text) || to < compact.length && turn(words, compact[to].start)) last = to;
    }
    if (to === from) throw new Error("Oversized transcript fragment");
    if (to < compact.length && last - from > (to - from) * 0.65) to = last;
    if (!needsGrouping(words, compact[from].start, compact[to]?.start ?? words.length)) {
      from = to;
      continue;
    }
    const parts = compact.slice(from, to).map(({ text, start }, j) => {
      return (j === 0 ? "" : turn(words, start) ? "|" : gap(words, start) >= 300 ? "~" : "") + text;
    });
    progress(Math.floor(100 * from / compact.length));
    const ends = await request(parts, signal);
    if (!Array.isArray(ends) || ends.at(-1) !== parts.length ||
      ends.some((n, i) => !Number.isInteger(n) || n <= (ends[i - 1] ?? 0)))
      throw new Error("Invalid sentence boundaries");
    for (const n of ends.slice(0, -1)) hints.add(compact[from + n].start);
    from = to;
  }
  return hints;
}

function boundaries(words, hints, pauses) {
  const text = words.map(w => w.text).join("");
  const starts = tokenStarts(text);
  let offset = 0;
  let depth = 0;
  let last = 0;
  let silence = 0;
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
    while (silence < pauses.length && pauses[silence][1] < w.end - 0.025) silence++;
    const quiet = pauses[silence];
    const separated = pause >= 100 || quiet && quiet[0] < w.end && quiet[1] >= w.end;
    const restart = separated && /(?:った|いた|した|んだ|ます|ない|だよ|だろ)って、$/.test(left) &&
      /^(?:これ|それ|あれ|じゃあ|どうして|なんで|ところで|でも)/.test(right);
    if (!depth && !quote && (terminal.test(left) || pause >= 270 && response.test(left))) {
      last = offset;
      return { required: true, cost: 0 };
    }
    const comma = /[、，,]$/.test(left);
    let cost = hints.has(i) ? -4 : pause < 200 && !comma ? 14 : 8;
    if (pause >= 1000) cost -= 9;
    else if (pause >= 650) cost -= 5;
    else if (pause >= 300) cost -= 3;
    if (comma) cost -= 2;
    if (/(?:です|ます|だよね|だよ|だね|だな|でした|ました|ません|なんだ|だった|だろう)$/.test(left)) cost -= 6;
    if (/(?:けど|ので|のに|て|ながら|たら|れば|から|って|という|とか|たり|けれども)[、,]?$/.test(left) && pause < 600 &&
      (hints.has(i) || !comma)) cost += 8;
    if (depth || !starts.has(offset) || !comma && joined.test(right) && !(hints.has(i) && pause >= 300)) cost += 18;
    if (quote || /[「『（]$/.test(left)) cost += 25;
    if (!depth && restart) cost = -4;
    return { cost, required: false };
  });
}

function quietBoundary(pauses, index, cue, next) {
  const middle = (cue.end + next.start) / 2;
  while (index < pauses.length && pauses[index][1] < middle - 0.06) index++;
  const pause = pauses[index];
  if (pause && pause[0] <= middle + 0.06 && pause[1] > cue.end - 0.06 &&
    pause[0] < next.start + 0.06 && pause[0] >= cue.start + 0.06 && pause[1] <= next.end - 0.06 &&
    Math.abs(pause[0] - cue.end) < 0.34 && Math.abs(pause[1] - next.start) < 0.34) {
    cue.end = pause[0];
    next.start = pause[1];
  }
  return index;
}

export function groupWords(words, duration, hints = new Set(), pauses = []) {
  if (!Number.isFinite(duration) || !words.length || words.some((w, i) =>
    typeof w.text !== "string" || !w.text || !Number.isFinite(w.start) || !Number.isFinite(w.end) ||
    w.start < 0 || w.start >= duration || w.end <= w.start || w.end - w.start > 60 ||
    i && w.start < words[i - 1].start)) throw new Error("Invalid timed transcript");
  words = alignPunctuation(words);
  const edges = boundaries(words, hints, pauses);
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
  let silence = 0;
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const next = cues[i + 1];
    if (i === 0) cue.start = Math.max(0, cue.start - 0.12);
    if (!next) cue.end = Math.min(duration, cue.end + 0.16);
    else {
      silence = quietBoundary(pauses, silence, cue, next);
      const middle = (cue.end + next.start) / 2;
      cue.end = Math.min(cue.end + 0.16, middle, next.end - 0.01);
      next.start = Math.max(next.start - 0.12, cue.end);
    }
    if (cue.end <= cue.start || cue.end > duration || cue.end - cue.start > 60)
      throw new Error("Invalid subtitle boundaries");
  }
  return cues;
}
