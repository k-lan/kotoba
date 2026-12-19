export const libraryOrigin = "kotoba://library";
export const youtubeOrigin = "https://www.youtube.com";

export function trusted(url) {
  const parsed = URL.parse(url);
  return parsed?.protocol === "kotoba:" && parsed.host === "library" && !parsed.username && !parsed.password;
}

const accounts = new Set([
  "https://accounts.google.com", "https://accounts.youtube.com", "https://consent.youtube.com",
]);

function origin(url) {
  const page = URL.parse(url);
  return page?.protocol === "https:" && !page.username && !page.password ? page.origin : "";
}

export function youtubePage(url) {
  return origin(url) === youtubeOrigin;
}

export function accountOrigin(url) {
  const site = origin(url);
  return accounts.has(site) ? site : "";
}

export function allowedPage(url) {
  return youtubePage(url) || !!accountOrigin(url);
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
