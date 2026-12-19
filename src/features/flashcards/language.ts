export type Token = string | string[];
export type Analysis = {
  tokens: [string, string, string, string, string, string][];
  patch?: [number, string[], number?];
  target?: string[];
  definition?: string;
};

export function annotated(text: string, tokens: Token[] = [], analysis?: Analysis) {
  const result = tokens.slice();
  if (analysis?.patch) {
    const [at, item, count = 1] = analysis.patch;
    result.splice(at, count, item);
  }
  if (!analysis) return result;
  const matches = new Map<string, string[]>();
  let cursor = 0;
  for (const [surface, reading, lemma, pos, form, base] of analysis.tokens) {
    const start = text.indexOf(surface, cursor);
    if (start < 0) continue;
    if (reading)
      matches.set(start + "-" + surface, [
        surface,
        base || reading,
        "",
        "",
        "",
        base && lemma !== surface ? lemma : "",
        pos,
        form,
        reading,
      ]);
    cursor = start + surface.length;
  }
  cursor = 0;
  return result.map((token) => {
    if (typeof token === "string" || !token[0]) return token;
    const start = text.indexOf(token[0], cursor);
    if (start < 0) return token;
    cursor = start + token[0].length;
    const extra = matches.get(start + "-" + token[0]);
    if (!extra) return token;
    if (!token[1]) return extra;
    return [
      ...token.slice(0, 6),
      extra[6] ?? "",
      extra[7] ?? "",
      token[1] === extra[1] ? (extra[8] ?? "") : "",
    ];
  });
}
