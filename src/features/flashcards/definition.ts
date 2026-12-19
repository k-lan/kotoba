export function renderDefinition(container: HTMLElement, text: string) {
  container.replaceChildren();
  const clean = text.replace(/[{}]/g, "").replace(/\[;[^\]]*\]/g, "")
    .replace(/(?<=[ぁ-んァ-ヶ一-龯]) +(?=[ぁ-んァ-ヶ一-龯])/g, "");
  let start = 0;
  for (const match of clean.matchAll(/([一-龯々]+)\[([^;\]]+)(?:;[^\]]*)?\]/g)) {
    container.append(clean.slice(start, match.index));
    const ruby = document.createElement("ruby");
    const rt = document.createElement("rt");
    rt.textContent = match[2]?.split(",")[0] ?? "";
    ruby.append(match[1] ?? "", rt);
    container.append(ruby);
    start = match.index + match[0].length;
  }
  container.append(clean.slice(start));
}
