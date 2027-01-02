export const libraryOrigin = "kotoba://library";
export const youtubeOrigin = "https://www.youtube.com";
export const netflixOrigin = "https://www.netflix.com";
const sites = {
  youtube: {
    origin: youtubeOrigin, id: /^[\w-]{11}$/,
    find: ({ searchParams }) => searchParams.get("v"),
    link: (id, time) => youtubeOrigin + "/watch?v=" + id + "&t=" + time + "s",
  },
  netflix: {
    origin: netflixOrigin, id: /^\d{5,12}$/,
    find: ({ pathname }) => /^\/watch\/(\d+)\/?$/.exec(pathname)?.[1] ?? null,
    link: (id, time) => netflixOrigin + "/watch/" + id + "?t=" + time,
  },
};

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

export function playerPage(url) {
  const site = origin(url);
  const key = Object.keys(sites).find(name => sites[name].origin === site);
  return key && { site: key, id: sites[key].find(new URL(url)) };
}

export const validId = (site, id) => Object.hasOwn(sites, site) && typeof id === "string" && sites[site].id.test(id);
export const videoLink = (site, id, time) => sites[site].link(id, Math.floor(time));

export function accountOrigin(url) {
  const site = origin(url);
  return accounts.has(site) ? site : "";
}

export function allowedPage(url) {
  return !!playerPage(url) || !!accountOrigin(url);
}

export function destination(text) {
  const value = text.trim();
  if (!value) return youtubeOrigin;
  const url = URL.parse(value) ?? URL.parse("https://" + value);
  if (url && ["www.youtube.com", "youtube.com", "m.youtube.com"].includes(url.hostname))
    return youtubeOrigin + url.pathname + url.search;
  if (url && ["www.netflix.com", "netflix.com"].includes(url.hostname)) return netflixOrigin + url.pathname + url.search;
  if (url?.hostname === "youtu.be" && /^\/[\w-]{11}$/.test(url.pathname)) {
    url.searchParams.set("v", url.pathname.slice(1));
    return youtubeOrigin + "/watch?" + url.searchParams;
  }
  return youtubeOrigin + "/results?search_query=" + encodeURIComponent(value);
}
