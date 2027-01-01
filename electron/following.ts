// A show whose next episodes are always here (docs/STANDARDS.md §11, Downloads): the next few that haven't been watched
// come down by themselves, and go once they have been. What a person downloaded themself stays until they remove it. Plain
// functions with no Electron or DOM imports; Android has the same rules in core/Following.kt, and both are held to the
// examples in tests/examples/following.json.
import { isDownloadable } from './downloadRules';
import type { DownloadEntry } from './types';

/** How many of a show's next episodes are kept here. */
export const AHEAD = 3;

/** The episode a show is at: the one that was stopped halfway, if that's the last thing watched of it, else the next in line. */
export function at<T extends { UserData?: any }>(last: T | undefined, next: T | undefined): T | undefined {
  return last?.UserData?.PlaybackPositionTicks > 0 && !last?.UserData.Played ? last : next;
}

/** Which episodes should be here: `from` is the one the show is at and those after it, in the show's order. `skip`: those removed by hand. */
export function ahead(from: any[], skip: string[]): string[] {
  const specials = from[0]?.ParentIndexNumber === 0;
  return from
    .filter((ep) => !ep.UserData?.Played && isDownloadable(ep) && !skip.includes(ep.Id))
    .filter((ep) => specials || ep.ParentIndexNumber !== 0)
    .slice(0, AHEAD)
    .map((ep) => ep.Id);
}

/** Those that came by themselves and have been watched. Not the one that's `open`, nor any the server hasn't heard about. */
export const watchedOnes = (entries: DownloadEntry[], open: string | undefined) =>
  entries.filter((e) => e.auto && e.played && !e.unsynced && !e.away && e.itemId !== open);

/**
 * Those of a show that came by themselves and aren't among its next ones any more: it was watched on from somewhere else.
 * They stay for as long as those in their place aren't here, and for good once they've been begun.
 */
export function leftBehind(entries: DownloadEntry[], seriesId: string, wanted: string[], open: string | undefined): DownloadEntry[] {
  const here = (id: string) => entries.some((e) => e.itemId === id && e.state === 'done' && !e.away);
  if (!wanted.length || !wanted.every(here)) return [];
  return entries.filter((e) => e.auto && !e.away && e.item?.SeriesId === seriesId && !wanted.includes(e.itemId) && !e.positionTicks && e.itemId !== open);
}
