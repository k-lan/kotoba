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

const letters = text => text.normalize("NFKC").replace(/[^\p{L}\p{N}]|ー/gu, "");
const label = word => String.fromCharCode(65 + (word.speaker ?? 0) % 26);

function sections(words) {
  const found = [];
  for (let from = 0, to; from < words.length; from = to) {
    let size = 0;
    let sentence = 0;
    let change = 0;
    for (to = from; to < words.length && size < 550; to++) {
      size += words[to].text.length;
      if (size < 330 || to + 1 === words.length || !terminal.test(words[to].text)) continue;
      sentence = to + 1;
      if (turn(words, to + 1)) change = to + 1;
    }
    if (to < words.length) to = change || sentence || to;
    found.push([from, to]);
  }
  return found;
}

function transcript(words, from, to) {
  let text = "";
  for (let i = from; i < to; i++) {
    const pause = i > from ? gap(words, i) : 0;
    if (i === from || label(words[i]) !== label(words[i - 1])) text += (text && "\n") + label(words[i]) + ": ";
    if (pause >= 200) text += "(" + (pause / 1000).toFixed(1) + ")";
    text += words[i].text;
  }
  return text;
}

function around(words, from, step, limit) {
  let at = from;
  for (let size = 0; size < limit && words[step < 0 ? at - 1 : at]; at += step) size += words[step < 0 ? at - 1 : at].text.length;
  return step < 0 ? transcript(words, at, from) : transcript(words, from, at);
}

function pick(words, queues, text, first) {
  const heads = new Map(Array.from(queues.keys(), name => [name, 0]));
  const picked = [];
  let steps = 0;
  function take(rest, last) {
    if (!rest) return true;
    if (++steps > 5000) return false;
    for (const name of new Set([last, first, ...queues.keys()])) {
      const i = queues.get(name)?.[heads.get(name)];
      const next = i === undefined ? "" : letters(words[i].text);
      if (i === undefined || !rest.startsWith(next)) continue;
      heads.set(name, heads.get(name) + 1);
      picked.push(i);
      if (take(rest.slice(next.length), name)) return true;
      picked.pop();
      heads.set(name, heads.get(name) - 1);
    }
    return false;
  }
  if (!take(text, first)) return;
  for (const [name, count] of heads) queues.get(name).splice(0, count);
  return picked.sort((a, b) => a - b);
}

function match(words, from, to, lines) {
  const queues = new Map();
  for (let i = from; i < to; i++) {
    const name = label(words[i]);
    if (!queues.has(name)) queues.set(name, []);
    queues.get(name).push(i);
  }
  const found = [];
  for (const line of lines) {
    const [, name, body] = /^([A-Z]):(.*)$/su.exec(line) ?? [];
    const text = letters((body ?? line).replace(/\(\d+\.\d\)/g, ""));
    if (!text) continue;
    const picked = pick(words, queues, text, name);
    if (!picked) continue;
    if (words[picked.at(-1)].end - words[picked[0]].start > 55) return;
    found.push(picked);
  }
  for (const i of [...queues.values()].flat()) {
    if (letters(words[i].text)) return;
    const line = found.findLast(l => l[0] < i) ?? found[0];
    line?.push(i);
    line?.sort((a, b) => a - b);
  }
  return found.length ? found : undefined;
}

export async function writeLines(words, request, signal, progress, pauses = []) {
  words = alignPunctuation(words);
  const queue = sections(words);
  const failed = new AbortController();
  const active = AbortSignal.any([signal, failed.signal]);
  const found = [];
  let done = 0;
  async function write(from, to) {
    active.throwIfAborted();
    const lines = await request({
      before: around(words, from, -1, 150), transcript: transcript(words, from, to), after: around(words, to, 1, 80),
    }, active);
    let picked = lines && match(words, from, to, lines);
    if (!picked && to - from > 120) {
      const half = from + Math.ceil((to - from) / 2);
      const sentence = words.slice(from, half).findLastIndex(w => terminal.test(w.text)) + 1;
      const middle = sentence ? from + sentence : half;
      await write(from, middle);
      return write(middle, to);
    }
    picked ??= split(words.slice(from, to), pauses).map(line => line.map(i => i + from));
    found.push(...picked);
    done += to - from;
    progress(Math.floor(100 * done / words.length));
  }
  async function work() {
    for (let next; next = queue.shift();) await write(...next);
  }
  try {
    await Promise.all(Array.from({ length: 20 }, work));
  } catch (error) {
    failed.abort();
    throw error;
  }
  return found.sort((a, b) => a[0] - b[0]);
}

function boundaries(words, pauses) {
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
    const ended = /(?:です|ます|だよね|だよ|だね|だな|でした|ました|ません|なんだ|だった|だろう)$/.test(left);
    let cost = pause < 200 && !comma ? 14 : 8;
    if (pause >= 1000) cost -= 9;
    else if (pause >= 650) cost -= 5;
    else if (pause >= 300) cost -= 3;
    if (comma) cost -= 2;
    if (ended) cost -= 6;
    if (/(?:けど|ので|のに|て|ながら|たら|れば|から|って|という|とか|たり|けれども)[、,]?$/.test(left) && pause < 600 && !comma) cost += 8;
    if (depth || !starts.has(offset) || !comma && joined.test(right)) cost += 18;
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

function split(words, pauses) {
  const edges = boundaries(words, pauses);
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
  const lines = [];
  for (let end = words.length; end > 0; end = previous[end])
    lines.push(Array.from({ length: end - previous[end] }, (_, i) => previous[end] + i));
  return lines.reverse();
}

export function groupWords(words, duration, lines, pauses = []) {
  if (!Number.isFinite(duration) || !words.length || words.some((w, i) =>
    typeof w.text !== "string" || !w.text || !Number.isFinite(w.start) || !Number.isFinite(w.end) ||
    w.start < 0 || w.start >= duration || w.end <= w.start || w.end - w.start > 60 ||
    i && w.start < words[i - 1].start)) throw new Error("Invalid timed transcript");
  words = alignPunctuation(words);
  const cues = (lines ?? split(words, pauses)).map(line => {
    const selected = line.map(i => words[i]);
    return {
      start: selected[0].start, end: Math.max(...selected.map(w => w.end)),
      text: selected.map(w => w.text).join(""),
    };
  });
  let silence = 0;
  for (let i = 1; i < cues.length; i++)
    if (cues[i - 1].end <= cues[i].start) silence = quietBoundary(pauses, silence, cues[i - 1], cues[i]);
  const exact = cues.map(({ start, end }) => ({ start, end }));
  for (const [i, cue] of cues.entries()) {
    const next = exact.slice(i + 1, i + 40).find(c => c.start >= exact[i].end);
    const ended = Math.max(0, ...cues.slice(Math.max(0, i - 40), i).map(c => c.end).filter(end => end <= exact[i].start));
    cue.start = Math.max(cue.start - 0.12, ended);
    cue.end = Math.min(cue.end + 0.16, next ? (exact[i].end + next.start) / 2 : duration);
    if (cue.end <= cue.start || cue.end > duration || cue.end - cue.start > 60)
      throw new Error("Invalid subtitle boundaries");
  }
  return cues;
}
