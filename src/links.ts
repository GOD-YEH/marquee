import type { Item } from './api/jellyfin';

/** A page about a title or a person, on the web. */
export interface Link {
  name: string;
  url: string;
}

const KNOWN: [host: string, name: string][] = [
  ['themoviedb.org', 'TMDB'],
  ['imdb.com', 'IMDb'],
];

const parsed = (url = '') => {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
};

/**
 * The pages the server knows about a title or a person: TMDB, IMDb, then the others by the names it gives
 * them. One of each, and web pages only. (Core Links.kt on Android, with the same tests.)
 */
export function linksOf(it: Pick<Item, 'ExternalUrls'>): Link[] {
  const found = new Map<string, Link>();
  for (const { Name, Url } of it.ExternalUrls ?? []) {
    const url = parsed(Url);
    if (!url || !/^https?:$/.test(url.protocol)) continue;
    // Its name for one of them has changed over the years ("TheMovieDb"); the address hasn't.
    const name = KNOWN.find(([host]) => url.hostname === host || url.hostname.endsWith(`.${host}`))?.[1] ?? Name?.trim();
    if (name && !found.has(name)) found.set(name, { name, url: url.href });
  }
  const place = ({ name }: Link) => (KNOWN.findIndex(([, n]) => n === name) + KNOWN.length + 1) % (KNOWN.length + 1);
  return [...found.values()].sort((a, b) => place(a) - place(b));
}

/** A title's or a person's page on the server's own website. */
export const serverPage = (server: string, it: Pick<Item, 'Id' | 'ServerId'>) =>
  `${server.replace(/\/+$/, '')}/web/#/details?id=${encodeURIComponent(it.Id)}${it.ServerId ? `&serverId=${encodeURIComponent(it.ServerId)}` : ''}`;
