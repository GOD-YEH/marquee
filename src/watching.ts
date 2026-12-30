// Continue Watching: what was stopped halfway and what comes next, one card for each show. Jellyfin has no
// way to take something out of it, so Marquee keeps a list of what was, with the account on the server
// (api/jellyfin.ts, takeOut), and every device leaves that out. It's back once it's played again, or once
// another episode comes next. The rules are Android's too (core, Watching.kt), with the same examples.
import type { Item } from './api/jellyfin';

/** At most so many that were stopped halfway, and so many that come next. */
const CARDS = 16;
/** What was taken out longest ago is forgotten past this. */
const MOST = 300;

/** A show has one card, whichever of its episodes it's for. */
const keyOf = (it: Item) => it.SeriesId || it.Id;
/** When it was last played, to the second. Never is before any time. */
const playedAt = (it: Item) => (it.UserData?.LastPlayedDate ?? '').slice(0, 19);

/** What's kept about a title that's taken out: "show or title|when it was last played|the episode that came next". */
export function removal(it: Item, resume: Item[], nextUp: Item[]): string {
  const mine = (x: Item) => keyOf(x) === keyOf(it);
  const last = [...resume, ...nextUp].filter(mine).map(playedAt).sort().pop() ?? '';
  return [keyOf(it), last, nextUp.find(mine)?.Id ?? ''].join('|');
}

/** The list with one more, in place of what it said about the same title. The newest is last. */
export const withRemoval = (removed: string[], one: string) => [...removed.filter((r) => r.split('|')[0] !== one.split('|')[0]), one].slice(-MOST);

/** The row. */
export function continueWatching(resume: Item[], nextUp: Item[], removed: string[]): Item[] {
  const out = new Map(removed.map((r) => r.split('|')).map(([key, last, next]) => [key, { last, next }]));
  /** What was kept about it, unless it was played since. */
  const kept = (it: Item) => {
    const r = out.get(keyOf(it));
    return r && playedAt(it) <= r.last ? r : undefined;
  };
  const halfway = resume.filter((it) => !kept(it)).slice(0, CARDS);
  const next = nextUp.filter((it) => kept(it)?.next !== it.Id).slice(0, CARDS);
  const seen = new Set<string>();
  return [...halfway, ...next].filter((it) => !seen.has(keyOf(it)) && seen.add(keyOf(it)));
}

/** How many to ask the server for, so that the row is as long without what was taken out. In steps, so that one more changes nothing. */
export const toAsk = (removed: string[] = []) => CARDS + Math.min(24, Math.ceil(removed.length / 8) * 8);
