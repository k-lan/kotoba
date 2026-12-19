function timestamp(value: string) {
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(value);
  if (!match) return 0;
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
}

export function youtubeLink(input: string) {
  const text = input.trim();
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : "https://" + text);
  if (!url || url.username || url.password || url.port) return;
  const { hostname, pathname, searchParams, hash } = url;
  let id;
  if (hostname === "youtu.be") id = pathname.slice(1).replace(/\/$/, "");
  else if (/^(?:(?:www|m|music)\.)?youtube\.com$/.test(hostname)) {
    id = pathname === "/watch" ? searchParams.get("v") : /^\/(?:shorts|embed|live)\/([^/]+)\/?$/.exec(pathname)?.[1];
  }
  if (!id || !/^[\w-]{11}$/.test(id)) return;
  const time = searchParams.get("t") ?? searchParams.get("start") ?? new URLSearchParams(hash.slice(1)).get("t");
  return { id, start: timestamp(time ?? "") };
}
