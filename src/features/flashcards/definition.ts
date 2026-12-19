const annotation = /\[(?:[^\]\n]*;[^\]\n]*|[ぁ-ゖァ-ヺー]+(?:,[ぁ-ゖァ-ヺー]+)?)\]/gu;

export function cleanText(text: string) {
  return text.replace(annotation, "").replace(/[{}]/g, "")
    .replace(/(?<=[ぁ-んァ-ヶ一-龯]) +(?=[ぁ-んァ-ヶ一-龯])/g, "")
    .replace(/ *\n[ \t\n]*/g, "\n").trim();
}

export function renderDefinition(container: HTMLElement, text: string) {
  container.replaceChildren();
  const normalized = text.replace(/[{}]/g, "").replace(/ *\n[ \t\n]*/g, "\n").trim();
  let start = 0;
  for (const match of normalized.matchAll(/([一-龯々]+)\[([ぁ-ゖァ-ヺー]+)(?:[,;][^\]\n]*)?\]/gu)) {
    container.append(normalized.slice(start, match.index).replace(annotation, ""));
    const ruby = document.createElement("ruby");
    const rt = document.createElement("rt");
    rt.textContent = match[2] ?? "";
    ruby.append(match[1] ?? "", rt);
    container.append(ruby);
    start = match.index + match[0].length;
  }
  container.append(normalized.slice(start).replace(annotation, ""));
}

export function alignWords(text:string, tokens: (string | string[])[] = []) {
  const result: (string | string[])[] = [];
  let offset = 0;
  for (const token of tokens) {
    if (typeof token === "string" || !token[0]) continue;
    const at = text.indexOf(token[0],offset);
    if (at < 0) continue;
    if (at > offset) result.push(text.slice(offset,at));
    result.push(token);
    offset = at + token[0].length;
  }
  if (offset < text.length) result.push(text.slice(offset));
  return result;
}
