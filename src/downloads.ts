// The desktop app's downloads, for every screen (docs/STANDARDS.md §11). The list lives in the main
// process (electron/downloads.ts); this keeps one copy of it here, updated as it changes, so the
// Downloads page, title pages and menus agree. The web version has no downloads: `HAS_DOWNLOADS` is
// false there and the screens leave them out.
import { useSyncExternalStore } from 'react';
import type { Item } from './api/jellyfin';
import { countLabel } from '../electron/downloadRules';
import type { DownloadEntry, DownloadsInfo } from '../electron/types';
import { onReach } from './reach';
import { learnDownload } from './titles';
import { notify } from './toast';

// The Mac app's screens load before src/macPlayer.ts finishes window.marquee, so the preload's own
// API (window.marqueeNative) is asked too.
export const HAS_DOWNLOADS = typeof window !== 'undefined' && !!(window.marquee?.downloads || window.marqueeNative?.downloads);

/** "this computer" in messages: "Downloaded to this computer". */
export const HERE = 'this computer';

let info: DownloadsInfo = { entries: [], perSecond: 0, folder: '', freeBytes: 0, following: [] };
const listeners = new Set<() => void>();
let started = false;

function set(next: DownloadsInfo) {
  info = next;
  listeners.forEach((l) => l());
}

/**
 * The whole list. Where titles were left shows on their cards and pages too: a place the server has
 * heard of is old news next to anything it says (but newer than a list kept from last time, learned
 * at 0); one it hasn't heard of is the newest there is.
 */
function setAll(next: DownloadsInfo) {
  for (const e of next.entries) learnDownload(e, e.unsynced ? performance.now() : 1);
  set(next);
}

function start() {
  if (started || !HAS_DOWNLOADS) return;
  started = true;
  const dl = window.marquee.downloads!;
  dl.onChange(setAll);
  dl.onPatch(({ itemId, change, perSecond }) => {
    const entries = info.entries.map((e) => (e.itemId === itemId ? { ...e, ...change } : e));
    const e = entries.find((x) => x.itemId === itemId);
    if (e && change.positionTicks != null) learnDownload(e, performance.now());
    set({ ...info, entries, perSecond });
  });
  void dl.info().then(setAll);
}

function subscribe(l: () => void) {
  start();
  listeners.add(l);
  return () => listeners.delete(l);
}

/**
 * What `pick` takes from the downloads of the person signed in, where new ones go and the space left
 * there. A screen is drawn again only when that changes, not each time some file is a little further.
 */
export function useDownloads<T>(pick: (d: DownloadsInfo) => T): T {
  return useSyncExternalStore(subscribe, () => pick(info));
}

export const findDownload = (d: DownloadsInfo, itemId: string): DownloadEntry | undefined => d.entries.find((e) => e.itemId === itemId);

/** One title's download, kept current. */
export const useDownload = (itemId: string) => useDownloads((d) => findDownload(d, itemId));

/**
 * Someone signed in: reads their list, and keeps the places in it and the server's in step until the
 * returned function is called. Now, after playing, when the network is back, and again later as long
 * as there's something the server hasn't heard. `told` runs when it learned something.
 */
export function followDownloads(told: () => void): () => void {
  if (!HAS_DOWNLOADS) return () => undefined;
  const dl = window.marquee.downloads!;
  let over = false;
  let timer = 0;
  let wait = 0;
  const sync = async (closed = false) => {
    const learned = await dl.sync(closed);
    if (over) return;
    if (learned) told();
    window.clearTimeout(timer);
    wait = info.entries.some((e) => e.unsynced) ? Math.min(Math.max(30_000, wait * 2), 300_000) : 0;
    if (wait) timer = window.setTimeout(() => void sync(), wait);
  };
  const now = (closed = false) => {
    wait = 0;
    void sync(closed);
  };
  const online = () => now();
  start();
  void dl.info().then(setAll);
  now();
  const offBack = onReach((news) => news === 'back' && now());
  const off = window.marquee.player.onEvent((e) => {
    if (e.type === 'ended') now(true);
  });
  window.addEventListener('online', online);
  return () => {
    over = true;
    window.clearTimeout(timer);
    off();
    offBack();
    window.removeEventListener('online', online);
  };
}

/** Something was marked as watched, or not: what comes by itself goes by that. */
export function watchedChanged() {
  if (HAS_DOWNLOADS && (info.entries.length || info.following.length)) void window.marquee.downloads!.sync();
}

/** Whether a show's next episodes come by themselves, and what keeps them from it. */
export const useFollowing = (seriesId: string) => useDownloads((d) => d.following.find((f) => f.seriesId === seriesId));

/** Has a show's next episodes come by themselves from now on, or no longer. */
export async function followShow(seriesId: string, on: boolean) {
  const why = await window.marquee.downloads!.follow(seriesId, on);
  if (why) notify(why, 'error');
  // While they do, the show's page says so itself.
  else if (!on) notify('Next episodes no longer download by themselves');
}

/** Starts downloading these episodes, one after the other. What it answers is how that went, for `notify`. */
export async function startDownloads(ids: string[]): Promise<[text: string, kind: 'info' | 'error']> {
  let started = 0;
  let why: string | null = null;
  for (const id of ids) {
    const r = await window.marquee.downloads!.start(id);
    if (r == null) started++;
    else why ??= r;
  }
  const line = `Downloading ${countLabel(started, 'episode')}`;
  return why ? [started > 0 ? `${line}. ${why}` : why, 'error'] : [line, 'info'];
}

/** Shows a download, or the folder they're in, in the Finder or Explorer. */
export async function showDownloads(itemId?: string) {
  const why = await window.marquee.downloads!.show(itemId);
  if (why) notify(why, 'error');
}

/** The address of a download's file (video, subtitle or artwork), served by the app. */
export const mediaUrl = (e: DownloadEntry, file: string) => `marquee-media://dl/${encodeURIComponent(e.itemId)}/${encodeURIComponent(file)}`;

/** A download's saved details with where it was left here and when, ready to open or play without the server. */
export function savedItem(e: DownloadEntry): Item {
  const last = e.item?.UserData?.LastPlayedDate;
  return {
    ...e.item,
    UserData: {
      ...(e.item?.UserData || {}),
      PlaybackPositionTicks: e.positionTicks,
      Played: e.played,
      LastPlayedDate: e.positionAt > (Date.parse(last ?? '') || 0) ? new Date(e.positionAt).toISOString() : last,
    },
  };
}
