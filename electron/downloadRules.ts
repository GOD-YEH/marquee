// Download rules shared by the main process (electron/downloads.ts) and the screens: names, what
// comes with a video, what a download's line says. The same rules as Android's core/Downloads.kt.
// No Node or browser APIs here, so both sides can use it.
import { httpMessage } from './http';
import type { DownloadEntry } from './types';

/** "740 MB", "9.8 GB", "48 GB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 10e9) return `${(bytes / 1e9).toFixed(0)} GB`;
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(0)} MB`;
  return `${(Math.max(0, bytes) / 1e3).toFixed(0)} KB`;
}

/** "S1 · E2" for an episode, else "". */
function episodeCode(it: any): string {
  if (it?.Type !== 'Episode') return '';
  const s = it.ParentIndexNumber != null ? `S${it.ParentIndexNumber}` : '';
  const e = it.IndexNumber != null ? `E${it.IndexNumber}` : '';
  return [s, e].filter(Boolean).join(' · ');
}

/** What a download is called in lists and messages: "Harbor Lights · S1 · E2 · Signal Fire", "Low Tide". */
export function downloadTitle(it: any): string {
  if (it?.Type === 'Episode') return [it.SeriesName, episodeCode(it), it.Name].filter(Boolean).join(' · ');
  return it?.Name || '';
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

export const isActive = (e: DownloadEntry) => e.state !== 'done' && e.state !== 'failed';

/** 0–1 while downloading; undefined while the size isn't known. */
export const fraction = (e: DownloadEntry) => (e.total > 0 ? Math.min(1, Math.max(0, e.bytes / e.total)) : undefined);

/** "1h 52m", "42m". */
function runtime(ticks?: number): string {
  if (!ticks) return '';
  const min = Math.round(ticks / 600_000_000);
  return min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`;
}

/** What a download's line says: "Downloading 42% · 1.2 GB of 2.8 GB", "Waiting for a connection"… */
export function downloadLine(e: DownloadEntry): string {
  switch (e.state) {
    case 'queued':
      return 'Waiting to start';
    case 'downloading': {
      const f = fraction(e);
      return f != null ? `Downloading ${Math.floor(f * 100)}% · ${formatBytes(e.bytes)} of ${formatBytes(e.total)}` : `Downloading · ${formatBytes(e.bytes)}`;
    }
    case 'waiting':
      return 'Waiting for a connection';
    case 'retrying':
      return 'Trying again soon';
    case 'done':
      return [runtime(e.item?.RunTimeTicks), formatBytes(e.total)].filter(Boolean).join(' · ');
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

/** The order the Downloads page lists them: still downloading (or stopped) first, then by show and episode, or name. */
export function sortDownloads(entries: DownloadEntry[]): DownloadEntry[] {
  const key = (e: DownloadEntry) => String(e.item?.SeriesName || e.item?.Name || '').toLowerCase();
  return [...entries].sort(
    (a, b) =>
      Number(a.state === 'done') - Number(b.state === 'done') ||
      key(a).localeCompare(key(b)) ||
      (a.item?.ParentIndexNumber ?? 0) - (b.item?.ParentIndexNumber ?? 0) ||
      (a.item?.IndexNumber ?? 0) - (b.item?.IndexNumber ?? 0),
  );
}

/**
 * The newer place wins: what was watched here without a connection goes to the server, unless the
 * title was played somewhere else since, in which case this computer takes the server's.
 * `serverPlayedAt` is the server's last-played time (ms), if it has one.
 */
export function positionSync(e: DownloadEntry, serverPlayedAt: number | undefined): 'send' | 'adopt' | 'nothing' {
  if (!e.unsynced) return 'nothing';
  if (serverPlayedAt != null && serverPlayedAt > e.positionAt) return 'adopt';
  return 'send';
}

/** The downloaded episode after `episode` in the same show, for Up Next without a connection. */
export function nextDownloadedEpisode(entries: DownloadEntry[], episode: any): any | undefined {
  const series = episode?.SeriesId;
  const season = episode?.ParentIndexNumber;
  const index = episode?.IndexNumber;
  if (!series || season == null || index == null) return undefined;
  return entries
    .filter((e) => e.state === 'done' && e.item?.SeriesId === series && e.item.ParentIndexNumber != null && e.item.IndexNumber != null)
    .map((e) => e.item)
    // After the last special there's nothing, rather than the show from its start.
    .filter((it) => (season !== 0 && it.ParentIndexNumber > season) || (it.ParentIndexNumber === season && it.IndexNumber > index))
    .sort((a, b) => a.ParentIndexNumber - b.ParentIndexNumber || a.IndexNumber - b.IndexNumber)[0];
}
