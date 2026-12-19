export const libraryOrigin = "kotoba://library";
export const youtubeOrigin = "https://www.youtube.com";

export function trusted(url) {
  const parsed = URL.parse(url);
  return parsed?.protocol === "kotoba:" && parsed.host === "library" && !parsed.username && !parsed.password;
}

export function youtubePage(url) {
  return URL.parse(url)?.origin === youtubeOrigin;
}

export function destination(text) {
  const value = text.trim();
  if (!value) return youtubeOrigin;
  const url = URL.parse(value) ?? URL.parse("https://" + value);
  if (url && ["www.youtube.com", "youtube.com", "m.youtube.com"].includes(url.hostname))
    return youtubeOrigin + url.pathname + url.search;
  if (url?.hostname === "youtu.be" && /^\/[\w-]{11}$/.test(url.pathname)) {
    url.searchParams.set("v", url.pathname.slice(1));
    return youtubeOrigin + "/watch?" + url.searchParams;
  }
  return youtubeOrigin + "/results?search_query=" + encodeURIComponent(value);
}
