// The picks at the top of Home. Chance chooses them from every movie and show there is, watched or not. What was up
// lately waits until the rest has had its turn, and whenever Home is come back to there are others. The same rules as
// Android's (core, Picks.kt), with the same examples.
import type { Item } from './api/jellyfin';

/** How many are up at a time. */
const PICKS = 6;

/** How many of those that were up are remembered. */
const MOST = 60;

/** What the server is asked for: titles in random order, more than are put up, so there's something to choose from. */
export const RANDOM = { recursive: true, includeItemTypes: 'Movie,Series', sortBy: 'Random', limit: 24, imageTypes: 'Backdrop', hasOverview: true, enableTotalRecordCount: false };

/** Those of the random ones to put up: the ones that never were, then what was up the longest ago. `before` has the latest last. */
export function choose(random: Item[], before: string[]): Item[] {
  return [...random].sort((a, b) => before.lastIndexOf(a.Id) - before.lastIndexOf(b.Id)).slice(0, PICKS);
}

/** `others` in place of `picks`. The one that's showing stays where it is, until its time is up. */
export function around(picks: Item[], showing: Item | undefined, others: Item[]): Item[] {
  if (!showing) return others;
  const at = Math.max(0, picks.findIndex((x) => x.Id === showing.Id));
  const rest = others.filter((x) => x.Id !== showing.Id).slice(0, PICKS - 1);
  return [...rest.slice(0, at), showing, ...rest.slice(at)];
}

/** What was up, with these as the latest. */
export function remember(before: string[], picks: Item[]): string[] {
  const now = picks.map((x) => x.Id);
  return [...before.filter((id) => !now.includes(id)), ...now].slice(-MOST);
}
