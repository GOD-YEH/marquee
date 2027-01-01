// What's known about the titles on screen, shared by every screen:
//   - each title as it last came from the server, so its page opens at once and fills in the rest;
//   - whether it's watched, a favorite, saved for later and how far along it is. A change shows everywhere at once,
//     before the server has answered, and is taken back if the server says no.
import { useCallback, useRef, useSyncExternalStore } from 'react';
import type { Item, Jellyfin, UserData } from './api/jellyfin';
import type { DownloadEntry } from '../electron/types';
import { savedAs } from './watchlist';

/** Enough for every list of a long session; past this the ones seen longest ago go. */
const MAX_SEEN = 5000;

const seen = new Map<string, Item>();
/** The titles that came with everything their page shows (cast, tracks, file details). */
const whole = new Set<string>();

/** `at` is when it was asked for, or changed here: older news never replaces newer. */
const state = new Map<string, { data: UserData; at: number }>();
/** Titles with a change on its way to the server, which it might not know about yet. */
const changing = new Map<string, number>();
const listeners = new Map<string, Set<() => void>>();
/** What was saved for later here, the last one first: the server's own list is older. */
let savedHere: Item[] = [];
/** Told of every change, of any title. */
const listening = new Set<() => void>();

const same = (a: UserData, b: UserData) =>
  !!a.Played === !!b.Played &&
  !!a.IsFavorite === !!b.IsFavorite &&
  (a.Rating ?? 0) === (b.Rating ?? 0) &&
  (a.PlaybackPositionTicks || 0) === (b.PlaybackPositionTicks || 0) &&
  a.UnplayedItemCount === b.UnplayedItemCount;

function put(id: string, data: UserData, at: number) {
  const cur = state.get(id);
  state.set(id, { data: cur && same(cur.data, data) ? cur.data : data, at });
  if (state.get(id)!.data === cur?.data) return;
  listeners.get(id)?.forEach((l) => l());
  listening.forEach((l) => l());
}

/** Remembers titles that came from the server, asked for at `asked` (performance.now()). */
export function learn(items: Item[], asked: number, everything = false) {
  for (const it of items) {
    if (!it?.Id) continue;
    const before = seen.get(it.Id);
    seen.delete(it.Id); // newest last, so the oldest go first below
    seen.set(it.Id, before ? { ...before, ...it } : it);
    if (everything) whole.add(it.Id);
    if (it.UserData && !changing.has(it.Id) && asked >= (state.get(it.Id)?.at ?? 0)) put(it.Id, it.UserData, asked);
  }
  for (const id of seen.keys()) {
    if (seen.size <= MAX_SEEN) break;
    seen.delete(id);
    whole.delete(id);
  }
}

/** Where a downloaded title was left on this computer, known at `at` like everything else here. */
export function learnDownload(e: DownloadEntry, at: number) {
  const now = state.get(e.itemId);
  if (changing.has(e.itemId) || at < (now?.at ?? 0)) return;
  const data = now?.data ?? seen.get(e.itemId)?.UserData ?? e.item?.UserData ?? NONE;
  put(e.itemId, { ...data, PlaybackPositionTicks: e.positionTicks, Played: e.played }, at);
}

/** A title seen before in any list, and whether everything its page shows is there. */
export const known = (id: string) => ({ item: seen.get(id), whole: whole.has(id) });

/** Forget everything: another person signs in. */
export function forget() {
  seen.clear();
  whole.clear();
  state.clear();
  savedHere = [];
}

const NONE: UserData = {};

/** Watched, favorite and progress of a title, as they're known now. */
export const userData = (item: Item): UserData => state.get(item.Id)?.data ?? item.UserData ?? NONE;

/** The same, kept current. */
export function useUserData(item: Item): UserData {
  const subscribe = useCallback(
    (l: () => void) => {
      const set = listeners.get(item.Id) ?? new Set();
      listeners.set(item.Id, set.add(l));
      return () => {
        set.delete(l);
        if (!set.size && listeners.get(item.Id) === set) listeners.delete(item.Id);
      };
    },
    [item.Id],
  );
  return useSyncExternalStore(subscribe, () => userData(item));
}

/** The title with its newest watched state. */
export function useCurrent(item: Item): Item {
  const data = useUserData(item);
  return data === (item.UserData ?? NONE) ? item : { ...item, UserData: data };
}

/** What may be on the watchlist: `list`, as the server had it, with what was saved here since, each as it stands now. */
export function useSavedTitles(list: Item[]): Item[] {
  const last = useRef<Item[]>([]);
  const subscribe = useCallback((l: () => void) => {
    listening.add(l);
    return () => void listening.delete(l);
  }, []);
  return useSyncExternalStore(subscribe, () => {
    const all = new Map([...savedHere, ...list].map((it) => [it.Id, it]));
    const now = [...all.values()].map((it) => [it, userData(it)] as const);
    const same = now.length === last.current.length && now.every(([it, data], i) => last.current[i].Id === it.Id && last.current[i].UserData === data);
    if (!same) last.current = now.map(([it, data]) => ({ ...it, UserData: data }));
    return last.current;
  });
}

const isGroup = (it: Item) => it.Type === 'Series' || it.Type === 'Season' || it.Type === 'BoxSet';
/** The titles seen so far that belong to a show or season. */
const inside = (it: Item) => [...seen.values()].filter((x) => (it.Type === 'Series' ? x.SeriesId === it.Id : it.Type === 'Season' && x.SeasonId === it.Id));
/** The season and show a title counts towards. */
const around = (it: Item) => [it.SeasonId, it.SeriesId].filter((id): id is string => !!id && id !== it.Id);

/** Shows `next` at once, tells the server, and puts things back if that fails. */
async function change(next: Map<string, UserData>, send: () => Promise<unknown>) {
  const before = new Map([...next.keys()].map((id) => [id, state.get(id)?.data ?? seen.get(id)?.UserData ?? NONE]));
  const now = performance.now();
  for (const [id, data] of next) {
    changing.set(id, (changing.get(id) ?? 0) + 1);
    put(id, data, now);
  }
  const settle = (data: Map<string, UserData>) => {
    for (const id of next.keys()) {
      const left = (changing.get(id) ?? 1) - 1;
      if (left > 0) changing.set(id, left);
      else changing.delete(id);
      // A second change made meanwhile (a double click) has the last word.
      if (left <= 0) put(id, data.get(id)!, performance.now());
    }
  };
  try {
    await send();
    settle(new Map([...next.keys()].map((id) => [id, state.get(id)!.data])));
  } catch (e) {
    settle(before);
    throw e;
  }
}

/** Marks a title, season or show watched or not (which also clears where it was left). */
export async function setPlayed(jf: Jellyfin, item: Item, played: boolean) {
  const mark = (it: Item): UserData => ({
    ...userData(it),
    Played: played,
    PlaybackPositionTicks: 0,
    ...(isGroup(it) && played && { UnplayedItemCount: 0 }),
  });
  await change(new Map([item, ...inside(item)].map((it) => [it.Id, mark(it)])), () => jf.setPlayed(item.Id, played));
  // How many are left in the season and the show is the server's to say.
  await refreshTitles(jf, [item.Id]).catch(() => undefined);
}

export function setFavorite(jf: Jellyfin, item: Item, on: boolean) {
  return change(new Map([[item.Id, { ...userData(item), IsFavorite: on }]]), () => jf.setFavorite(item.Id, on));
}

/** Saves a film or show for later, or takes it off the watchlist (src/watchlist.ts). */
export function setSaved(jf: Jellyfin, item: Item, on: boolean) {
  const now = userData(item);
  const Rating = on ? savedAs(Date.now(), !!now.Played) : undefined;
  savedHere = [...(on ? [item] : []), ...savedHere.filter((it) => it.Id !== item.Id)];
  return change(new Map([[item.Id, { ...now, Rating }]]), () => jf.setSaved(item.Id, Rating));
}

/** Asks again how titles stand, with the seasons and shows they belong to (after playing them). */
export function refreshTitles(jf: Jellyfin, ids: Iterable<string>) {
  const want = new Set<string>();
  for (const id of ids) {
    want.add(id);
    const it = seen.get(id);
    if (!it) continue;
    for (const x of around(it)) want.add(x);
    if (it.Type === 'Series') for (const x of inside(it)) if (x.Type === 'Season') want.add(x.Id);
  }
  return want.size ? jf.byIds([...want]) : Promise.resolve();
}
