// The desktop app's downloads, for every screen (docs/STANDARDS.md §11). The list lives in the main
// process (electron/downloads.ts); this keeps one copy of it here, updated as it changes, so the
// Downloads page, title pages and menus agree. The web version has no downloads: `HAS_DOWNLOADS` is
// false there and the screens leave them out.
import { useSyncExternalStore } from 'react';
import type { Item } from './api/jellyfin';
import type { DownloadEntry, DownloadsInfo } from '../electron/types';
import { notify } from './toast';

// The Mac app's screens load before src/macPlayer.ts finishes window.marquee, so the preload's own
// API (window.marqueeNative) is asked too.
export const HAS_DOWNLOADS = typeof window !== 'undefined' && !!(window.marquee?.downloads || window.marqueeNative?.downloads);

/** "this computer" in messages: "Downloaded to this computer". */
export const HERE = 'this computer';

let info: DownloadsInfo = { entries: [], folder: '', freeBytes: 0 };
const listeners = new Set<() => void>();
let started = false;

function start() {
  if (started || !HAS_DOWNLOADS) return;
  started = true;
  const set = (next: DownloadsInfo) => {
    info = next;
    listeners.forEach((l) => l());
  };
  window.marquee.downloads!.onChange(set);
  void window.marquee.downloads!.info().then(set);
}

function subscribe(l: () => void) {
  start();
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Downloads of the person signed in, where new ones go and the space left there. */
export function useDownloads(): DownloadsInfo {
  return useSyncExternalStore(subscribe, () => info);
}

/** Re-reads the list (after signing in as someone else). */
export function refreshDownloads() {
  if (HAS_DOWNLOADS) void window.marquee.downloads!.info().then((next) => {
    info = next;
    listeners.forEach((l) => l());
  });
}

export const findDownload = (d: DownloadsInfo, itemId: string): DownloadEntry | undefined => d.entries.find((e) => e.itemId === itemId);

/** Shows a download, or the folder they're in, in the Finder or Explorer. */
export async function showDownloads(itemId?: string) {
  const why = await window.marquee.downloads!.show(itemId);
  if (why) notify(why, 'error');
}

/** The address of a download's file (video, subtitle or artwork), served by the app. */
export const mediaUrl = (e: DownloadEntry, file: string) => `marquee-media://dl/${encodeURIComponent(e.itemId)}/${encodeURIComponent(file)}`;

/** A download's saved details with where it was left here, ready to open or play without the server. */
export function savedItem(e: DownloadEntry): Item {
  return {
    ...e.item,
    UserData: { ...(e.item?.UserData || {}), PlaybackPositionTicks: e.positionTicks, PlayedPercentage: undefined, Played: e.played },
  };
}
