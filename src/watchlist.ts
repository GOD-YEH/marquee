// The watchlist: films and shows saved for later, with the account on the server, so every device has the same.
//
// Jellyfin has no list for it, but it keeps a number from 0 to 10 with every title for everyone, which none of its
// apps show, and counts 6.5 and more as "liked". Other apps already take that for a watchlist. Unlike a list of our own
// it stays when a film's file is replaced, and two devices can't overwrite each other's. So that the last one saved is
// the first in the row, the number says when that was: 7, and the seconds since 1970 as what's after the point. It's 8
// for a title that had been watched already and is to be watched again.
//
// A title leaves the list by being watched. The rules are Android's too (core, Watchlist.kt), with the same examples.
import type { Item, UserData } from './api/jellyfin';

const SECONDS = 1e10;
/** What other apps put there. When it was isn't known then. */
const LIKED = 10;
/** So long after it was watched a title that was saved lets go of its number: until then, marking it unwatched brings it back. */
const DAY = 24 * 3600;

/** What's kept with a title that's saved at `now` (ms). */
export const savedAs = (now: number, watched: boolean) => (watched ? 8 : 7) + Math.floor(now / 1000) / SECONDS;

/** When it was saved here, in seconds since 1970. 0 when that isn't known, or the number means something else: someone's own 7.5. */
export function savedAt(rating: number | null | undefined): number {
  const s = Math.round(((rating ?? 0) % 1) * SECONDS);
  return rating! >= 7 && rating! < 9 && s % 1e8 && s > 1.7e9 && s < 4e9 ? s : 0;
}

const watchedAt = (d: UserData) => Date.parse(d.LastPlayedDate ?? '') / 1000;

/** It's saved, and hasn't been watched since. */
export function isSaved(d: UserData): boolean {
  const at = savedAt(d.Rating);
  if (!at && d.Rating !== LIKED) return false;
  // One to be watched again. A show doesn't say when it was: it stays until it's taken off.
  return !d.Played || (at > 0 && d.Rating! >= 8 && !(watchedAt(d) > at));
}

/** It was saved here and has been watched for a while: the server can forget that it was. */
export const isDone = (d: UserData, now: number) => savedAt(d.Rating) > 0 && !isSaved(d) && watchedAt(d) < now / 1000 - DAY;

/** The row: the last one saved first, without what's in Continue Watching, which is above it. */
export function watchlist(items: Item[], watching: Item[]): Item[] {
  const there = new Set(watching.map((it) => it.SeriesId || it.Id));
  const seen = new Set<string>();
  // A film that's in two libraries is saved in both at once.
  const keyOf = (it: Item) => (savedAt(it.UserData?.Rating) ? `${it.Name}|${it.UserData!.Rating}` : it.Id);
  return items
    .filter((it) => isSaved(it.UserData ?? {}) && !there.has(it.Id) && !seen.has(keyOf(it)) && seen.add(keyOf(it)))
    .sort((a, b) => savedAt(b.UserData?.Rating) - savedAt(a.UserData?.Rating));
}
