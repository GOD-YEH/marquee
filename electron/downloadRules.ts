// Download rules shared by the main process (electron/downloads.ts) and the screens: names, what
// comes with a video, what a download's line says, whose place counts. The same rules as Android's
// core/Downloads.kt. No Node or browser APIs here, so both sides can use it.
import { httpMessage } from './http';
import { limitName } from './quality';
import type { DownloadEntry, DownloadPlace, DownloadState, Follow } from './types';

/** "740 MB", "9.8 GB", "48 GB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 10e9) return `${(bytes / 1e9).toFixed(0)} GB`;
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(0)} MB`;
  return `${(Math.max(0, bytes) / 1e3).toFixed(0)} KB`;
}

/** "1 episode", "5 episodes". */
export const countLabel = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "S1 · E2" for an episode, else "". */
function episodeCode(it: any): string {
  if (it?.Type !== 'Episode') return '';
  const s = it.ParentIndexNumber != null ? `S${it.ParentIndexNumber}` : '';
  const e = it.IndexNumber != null ? `E${it.IndexNumber}` : '';
  return [s, e].filter(Boolean).join(' · ');
}

/** Windows refuses these as file names, whatever the extension. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** A name safe on Windows and macOS: letters, digits, spaces and a few marks, at most 80 characters. */
export function safeName(text: string): string {
  const cleaned = Array.from(text)
    .map((c) => (/[\p{L}\p{N}]/u.test(c) || " -_().,'&".includes(c) ? c : ' '))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    // Windows drops dots and spaces at the end of a name.
    .replace(/[. ]+$/, '')
    .trim();
  if (!cleaned) return 'video';
  return RESERVED.test(cleaned) ? `${cleaned}_` : cleaned;
}

/** The video's name without its extension: "Harbor Lights - S1 · E2 - Signal Fire" reads "Harbor Lights - S1 E2 - Signal Fire". */
export function downloadBaseName(it: any): string {
  const base =
    it?.Type === 'Episode'
      ? [it.SeriesName, episodeCode(it).replace(' · ', ' '), it.Name].filter(Boolean).join(' - ')
      : [it?.Name, it?.ProductionYear ? `(${it.ProductionYear})` : ''].filter(Boolean).join(' ');
  return safeName(base);
}

/** The file's extension from the source's container. Jellyfin can give a list ("mov,mp4,m4a"): pick the name people know. */
export function containerExt(container?: string): string {
  const names = (container || '')
    .toLowerCase()
    .split(',')
    .map((n) => n.trim().replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
  if (names.includes('mp4')) return 'mp4';
  if (names.includes('mkv') || names.includes('matroska')) return 'mkv';
  return names[0] || 'mkv';
}

const PICTURE_SUBS = new Set(['pgssub', 'pgs', 'dvdsub', 'vobsub', 'dvbsub', 'dvb_subtitle', 'hdmv_pgs_subtitle']);
const ASS_SUBS = new Set(['ass', 'ssa']);

/**
 * Text subtitles to save with a download, with the format each is fetched in (ASS stays ASS, the
 * rest come as SRT, which the server converts). External ones always; ones inside the file too
 * when the player can't read them from it (`embedded`: the Mac app's in-page player). Picture
 * subtitles (PGS, VobSub) can't become text, so they stay inside the file or on the server.
 */
export function subtitlesToSave(source: any, embedded: boolean): { index: number; format: string }[] {
  return ((source?.MediaStreams || []) as any[])
    .filter((s) => s.Type === 'Subtitle' && (s.IsExternal || embedded))
    .filter((s) => !PICTURE_SUBS.has(String(s.Codec || '').toLowerCase()) && s.IsTextSubtitleStream !== false)
    .map((s) => ({ index: s.Index as number, format: ASS_SUBS.has(String(s.Codec || '').toLowerCase()) ? 'ass' : 'srt' }));
}

/** Whether an item can be downloaded: a single video, allowed by the server, with a file on it. */
export function isDownloadable(it: any): boolean {
  return (
    ['Movie', 'Episode', 'Video', 'MusicVideo'].includes(it?.Type) &&
    it?.CanDownload !== false &&
    ((it?.MediaSources || []) as any[]).some((m) => !m.IsRemote)
  );
}

/** On its way, or paused: not here yet. */
export const isComing = (e: Pick<DownloadEntry, 'state'>) => e.state !== 'done' && e.state !== 'failed';

/** Goes on by itself, now or once it can. */
export const isActive = (e: Pick<DownloadEntry, 'state'>) => isComing(e) && e.state !== 'paused';

/** Kept free on the disk beyond what downloads need. */
export const SPARE_BYTES = 500e6;

/** How large a new download can be: what's free, less what the others still have to bring. */
export const roomFor = (free: number, entries: DownloadEntry[]) => free - SPARE_BYTES - entries.filter(isComing).reduce((n, e) => n + Math.max(0, e.total - e.bytes), 0);

/** How much of the disk these take. */
export const sizeHere = (entries: DownloadEntry[]) => entries.reduce((n, e) => n + (e.state === 'done' ? e.total : e.bytes), 0);

/** Won't come right by itself: shown in the warning colour. */
export const needsHelp = (e: DownloadEntry) => e.state === 'failed' || !!e.away;

/** One person's copy of one title: two people on a computer each have their own. */
export const downloadKey = (e: { userId: string; itemId: string }) => `${e.userId}/${e.itemId}`;

/** 0–1 while downloading; undefined while the size isn't known. */
export const fraction = (e: DownloadEntry) => (e.total > 0 ? Math.min(1, Math.max(0, e.bytes / e.total)) : undefined);

/** "1h 52m", "42m"; at least "1m". */
function runtime(ticks?: number): string {
  if (!ticks) return '';
  const min = Math.max(1, Math.round(ticks / 600_000_000));
  return min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`;
}

/** "42% of 2.8 GB", or "1.2 GB so far" when the whole size isn't known. */
function soFar(e: DownloadEntry): string {
  const f = fraction(e);
  // How large a copy gets is known once it's made.
  return f != null ? `${Math.floor(f * 100)}% of ${e.copy ? 'about ' : ''}${formatBytes(e.total)}` : `${formatBytes(e.bytes)} so far`;
}

/** "3m left", "1h 20m left", at `perSecond` bytes a second; empty while that can't be told. */
export function timeLeft(bytes: number, perSecond: number): string {
  return bytes > 0 && perSecond > 0 ? `${runtime(Math.max(60, bytes / perSecond) * 10_000_000)} left` : '';
}

/** About one that came by itself, as one of a show's next episodes. */
export const ONCE_WATCHED = 'Until watched';

/** What a download's line says: "42% of 2.8 GB · 3m left" (at `perSecond` bytes a second), "Waiting for a connection"… */
export function downloadLine(e: DownloadEntry, perSecond = 0): string {
  switch (e.state) {
    case 'queued':
      return 'Waiting to start';
    case 'downloading':
      return [soFar(e), timeLeft(e.total - e.bytes, perSecond)].filter(Boolean).join(' · ');
    case 'waiting':
      return 'Waiting for a connection';
    case 'retrying':
      return 'Waiting for the server';
    case 'stopped':
      return e.error || 'Waiting to start';
    case 'paused':
      return e.bytes > 0 ? `Paused · ${soFar(e)}` : 'Paused';
    case 'done':
      if (e.away) return 'Its drive isn’t connected';
      return [!e.auto && runtime(e.item?.RunTimeTicks), e.copy && limitName(e.copy), formatBytes(e.total), e.auto && ONCE_WATCHED].filter(Boolean).join(' · ');
    case 'failed':
      return e.error || 'The download stopped.';
  }
}

/** Why a download stopped, from the server's HTTP status. */
export function downloadError(status: number): string {
  if (status === 403) return 'The server doesn’t allow downloads for your account.';
  if (status === 404) return 'The server couldn’t find the file.';
  return httpMessage(status);
}

/** The order the Downloads page lists them: those not here yet first, as they'll come down; then by show and episode, or name. */
export function sortDownloads(entries: DownloadEntry[]): DownloadEntry[] {
  const key = (e: DownloadEntry) => String(e.item?.SeriesName || e.item?.Name || '').toLowerCase();
  const coming = entries.filter((e) => e.state !== 'done').sort((a, b) => a.addedAt - b.addedAt);
  const here = entries
    .filter((e) => e.state === 'done')
    .sort(
      (a, b) =>
        key(a).localeCompare(key(b)) ||
        (a.item?.ParentIndexNumber ?? 0) - (b.item?.ParentIndexNumber ?? 0) ||
        (a.item?.IndexNumber ?? 0) - (b.item?.IndexNumber ?? 0),
    );
  return [...coming, ...here];
}

/**
 * The newer place wins. What was watched here without a connection goes to the server, unless the
 * title was played somewhere else since; what was watched elsewhere comes here. `there` is the
 * server's title, asked for at `asked` (ms): what was played here since then is newer.
 */
export function positionSync(e: DownloadEntry, there: any, asked: number): 'send' | 'adopt' | 'nothing' {
  const data = there?.UserData;
  if (!data) return 'nothing';
  if (e.unsynced) return Date.parse(data.LastPlayedDate || '') > e.positionAt ? 'adopt' : 'send';
  const same = (data.PlaybackPositionTicks || 0) === e.positionTicks && !!data.Played === e.played;
  return e.positionAt >= asked || same ? 'nothing' : 'adopt';
}

/** Reads the saved list. One title that can't be read doesn't take the others with it; `whole` is false when there was one. */
export function readDownloads(text: string): { entries: DownloadEntry[]; follows: Follow[]; whole: boolean } {
  let list: unknown;
  let shows: unknown;
  try {
    ({ entries: list, follows: shows } = JSON.parse(text) ?? {});
  } catch {
    /* half a file */
  }
  const follows = (Array.isArray(shows) ? shows : [])
    .filter((f) => typeof f?.userId === 'string' && typeof f.seriesId === 'string')
    .map(({ userId, seriesId, skip }) => ({ userId, seriesId, skip: Array.isArray(skip) ? skip.map(String) : [] }));
  if (!Array.isArray(list)) return { entries: [], follows, whole: false };
  const words = ['itemId', 'userId', 'server', 'sourceId', 'folder', 'file', 'state'];
  const entries = list
    .filter((e) => e && typeof e.item === 'object' && e.item && words.every((k) => typeof e[k] === 'string' && e[k]))
    .map((e) => ({ ...e, bytes: Number(e.bytes) || 0, total: Number(e.total) || 0, subtitles: Array.isArray(e.subtitles) ? e.subtitles : [], positionTicks: Number(e.positionTicks) || 0, positionAt: Number(e.positionAt) || 0 }));
  return { entries, follows, whole: entries.length === list.length };
}

/** Where a download was left, saved apart from the list, which is long. */
export const placeOf = (e: DownloadEntry): DownloadPlace => ({ positionTicks: e.positionTicks, played: e.played, unsynced: e.unsynced, positionAt: e.positionAt });

/** `e` with its saved place, unless the list knows a newer one. */
export function withPlace(e: DownloadEntry, saved: DownloadPlace | undefined): DownloadEntry {
  return saved && saved.positionAt >= e.positionAt ? { ...e, ...saved } : e;
}

/** The downloaded episode after `episode` in the same show, for Up Next without a connection. */
export function nextDownloadedEpisode(entries: DownloadEntry[], episode: any): any | undefined {
  const series = episode?.SeriesId;
  const season = episode?.ParentIndexNumber;
  const index = episode?.IndexNumber;
  if (!series || season == null || index == null) return undefined;
  return entries
    .filter((e) => e.state === 'done' && !e.away && e.item?.SeriesId === series && e.item.ParentIndexNumber != null && e.item.IndexNumber != null)
    .map((e) => e.item)
    // After the last special there's nothing, rather than the show from its start.
    .filter((it) => (season !== 0 && it.ParentIndexNumber > season) || (it.ParentIndexNumber === season && it.IndexNumber > index))
    .sort((a, b) => a.ParentIndexNumber - b.ParentIndexNumber || a.IndexNumber - b.IndexNumber)[0];
}

// ---------- Choosing several at once (docs/STANDARDS.md §4 "Choosing several") ----------

/** Some of a list that one press chooses, or lets go again. */
export interface Group {
  name: string;
  ids: string[];
}

/** Everything there is, then what sets some of it apart: a group with none or all of it doesn't. */
const groupsIn = (all: string[], some: Group[]): Group[] => [{ name: 'All', ids: all }, ...some.filter((g) => g.ids.length > 0 && g.ids.length < all.length)];

/** On the Downloads page: what's watched, and each show with more than one. */
export function downloadGroups(entries: DownloadEntry[]): Group[] {
  const shows = new Map<string, Group>();
  for (const { itemId, item } of entries) {
    if (item?.Type !== 'Episode' || !item.SeriesName) continue;
    const id = item.SeriesId || item.SeriesName;
    const show = shows.get(id) ?? { name: item.SeriesName, ids: [] };
    shows.set(id, { ...show, ids: [...show.ids, itemId] });
  }
  const watched = entries.filter((e) => e.state === 'done' && e.played).map((e) => e.itemId);
  const many = [...shows.values()].filter((g) => g.ids.length > 1).sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  return groupsIn(entries.map((e) => e.itemId), [{ name: 'Watched', ids: watched }, ...many]);
}

/** In a season: what isn't watched yet, and what's here. */
export function seasonGroups(episodes: { id: string; played: boolean; state?: DownloadState }[]): Group[] {
  const ids = (some: typeof episodes) => some.map((e) => e.id);
  return groupsIn(ids(episodes), [
    { name: 'Unwatched', ids: ids(episodes.filter((e) => !e.played)) },
    { name: 'Downloaded', ids: ids(episodes.filter((e) => e.state === 'done')) },
  ]);
}

/** What's chosen after a press on one of them, or on a group: those too, or without them when they all were. */
export function pressed(chosen: ReadonlySet<string>, ids: string[]): Set<string> {
  const all = ids.every((id) => chosen.has(id));
  return new Set(all ? [...chosen].filter((id) => !ids.includes(id)) : [...chosen, ...ids]);
}

/** From one to another in a list, whichever comes first; only `to` when `from` isn't in it. */
export function stretch(ids: string[], from: string | undefined, to: string): string[] {
  const [a, b] = [ids.indexOf(from ?? ''), ids.indexOf(to)];
  return a < 0 || b < 0 ? [to] : ids.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** Which of those chosen each action is for, by how their download stands (undefined: there's none). */
export const ACTS_ON = {
  Download: (state?: DownloadState) => !state || state === 'failed',
  Pause: (state?: DownloadState) => !!state && isActive({ state }),
  Resume: (state?: DownloadState) => state === 'paused' || state === 'failed',
  Remove: (state?: DownloadState) => !!state,
};

/** What an action's button says: how many it's for, when that isn't all of those chosen. */
export const actionLabel = (name: keyof typeof ACTS_ON, of: number, chosen: number) => (of > 0 && of < chosen ? `${name} ${of}` : name);

/** What's said once downloads were removed, or cancelled on their way. `here`: "this computer". */
export function removedLine(gone: DownloadEntry[], here: string): string {
  const [e] = gone;
  if (gone.length !== 1 || !e) return `Removed ${countLabel(gone.length, 'download')}`;
  return e.state === 'done' ? `Removed ${e.item?.Name} from ${here}` : `${e.state === 'failed' ? 'Removed' : 'Cancelled'} ${e.item?.Name}`;
}
