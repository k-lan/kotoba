const reading = /([\p{Script=Han}々]+)[(（]([ぁ-ゖァ-ヺー]+)[)）]/gu;
const speaker = /(?:^|\n)\s*[（(]([^（）()\n]{2,16})[）)]/gu;
const role = /[部班員長役徒会組]|先生|先輩|男子|女子|一同/u;
const limit = 200;

export function findNames(texts: readonly string[]) {
  const names = new Set<string>();
  for (const raw of texts) {
    const text = raw.replace(/\p{Cf}/gu, "");
    for (const { 1: name = "", 2: kana = "" } of text.matchAll(reading))
      if (name.length > 1 && name.length < 6 && kana.length >= name.length) names.add(name);
    for (const { 1: label = "" } of text.replace(reading, "$1").matchAll(speaker))
      for (const [name] of label.matchAll(/[\p{Script=Han}々]{2,6}/gu)) names.add(name);
  }
  for (const name of [...names].sort((a, b) => b.length - a.length)) {
    const part = [...names].find(other => name !== other && name.length - other.length > 1 &&
      (name.startsWith(other) || name.endsWith(other)));
    if (!part) continue;
    names.delete(name);
    names.add(name.startsWith(part) ? name.slice(part.length) : name.slice(0, -part.length));
  }
  return [...new Set(Array.from(names, name => name.replace(/[君様氏]$/u, "")))]
    .filter(name => name.length > 1 && !role.test(name)).sort().slice(0, limit);
}
