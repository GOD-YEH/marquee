// What the controls show about the video: its titles, its seek-bar thumbnails and the state the
// controls start from. Plain functions with no Electron or DOM imports, shared by the desktop
// player (playback.ts, mpv) and the web one (src/web/player.ts).

import { PLAYER_DEFAULTS, type OverlayState, type PlayPreview, type PlayRequest } from './types';

/** Thrown by a play() that was closed, or overtaken by another one, while it was still opening. Nothing went wrong. */
export class Superseded extends Error {}

/**
 * Sends the players' reports to the server one after another, so "stopped" can't arrive after the
 * next video's "playing". Nothing waits for them to play, and a slow server doesn't pile them up:
 * the regular "still playing" ones are left out while others are on their way.
 */
export class ReportQueue {
  private last: Promise<void> = Promise.resolve();
  private waiting = 0;

  /** Resolves once this one has been sent (or couldn't be). */
  add(send: () => Promise<unknown>, regular = false): Promise<void> {
    if (regular && this.waiting) return Promise.resolve();
    this.waiting++;
    const done = () => {
      this.waiting--;
    };
    return (this.last = this.last.then(send).then(done, done));
  }

  /** Resolves once everything handed over so far has been sent. Null when nothing is on its way. */
  get pending(): Promise<void> | null {
    return this.waiting ? this.last : null;
  }
}

/** Whether a Jellyfin media source is HDR (or Dolby Vision): picture modes leave it as it is. */
export function isHdr(source: any): boolean {
  const vs = (source?.MediaStreams || []).find((x: any) => x.Type === 'Video');
  const sdr = (v?: string) => !v || /^(SDR|Unknown)$/i.test(v);
  return !!vs && !(sdr(vs.VideoRange) && sdr(vs.VideoRangeType));
}

/**
 * The picture's size as the server has it, before the file is open; what the file says later counts. Nothing for one
 * that's stored squeezed or on its side: those are the stored picture's numbers, not the one on screen.
 */
export function shapeOf(source: any): { width: number; height: number } | null {
  const v = (source?.MediaStreams || []).find((x: any) => x.Type === 'Video');
  return v?.Width > 0 && v?.Height > 0 && !v.IsAnamorphic && !v.Rotation ? { width: v.Width, height: v.Height } : null;
}

/** Whether the screen handed over all of the video's details, so the server needn't be asked for them. */
export const knows = (req: PlayRequest) => !!(req.item?.Chapters && req.item.MediaSources?.length);

/** Jellyfin counts time in ticks of 100 ns. */
export const TICKS = 10_000_000;

/** A report without an answer after this long is given up: the ones behind it may have a connection that works. */
export const REPORT_MS = 10_000;

// When the connection drops, in both players (docs/STANDARDS.md §8, "When something goes wrong").
/** The waits between tries, in ms: a little under two minutes in all. */
export const RETRY_MS = [500, 1_000, 2_000, 4_000, 8_000, 15_000, 15_000, 30_000, 30_000];
/** The video has waited this long for more of itself, with nothing arriving: is the server still there? */
export const QUIET_MS = 5_000;
/** And when it is, but still sends nothing for this long, the file is asked for again. */
export const STALL_MS = 25_000;
export const RECONNECTING = 'Reconnecting…';

/** Whether `next`, the one after `episode` in the server's list, follows on from it: a show's specials come before its first season there. */
export const followsOn = (episode: any, next: any): boolean =>
  !!next && next.Id !== episode.Id && !(episode.ParentIndexNumber === 0 && next.ParentIndexNumber === 1 && next.IndexNumber === 1);

/** The episode after this one, as it's asked for. */
export const following = (c: { req: PlayRequest; next?: any }): PlayRequest => ({
  session: c.req.session,
  itemId: c.next.Id,
  startTicks: goesOnFrom(c.next),
  preview: previewOf(c.req.session.server, c.next),
});

/** The next episode is made ready with so many seconds left of this one, or as soon as it's offered. That doesn't keep, so it's done again after a while. */
const NEXT_S = 60;
export const NEXT_AGAIN_MS = 30_000;
/** Whether it's time for that. The one that plays comes first: it has to be here to its end, or a little ahead. */
export const nearNext = (s: OverlayState) =>
  !s.paused && s.duration > 0 && (s.prompt?.kind === 'next' || s.duration - s.position < NEXT_S) && (s.bufferedTo ?? 0) >= Math.min(s.duration - 1, s.position + 10);

/**
 * Where a title carries on, in ticks: where it was left, or undefined (its start) when that's in its
 * first half minute, or so near its end that there's nothing left to see.
 */
export function carryOn(item: any): number | undefined {
  const at = item?.UserData?.PlaybackPositionTicks || 0;
  const end = item?.RunTimeTicks || Infinity;
  return at > 30 * TICKS && at < end - 10 * TICKS ? at : undefined;
}

/** After a break this long a title goes on so many seconds before where it was left. The server only keeps when it was last started, so it's longer than a film. */
const BREAK_MS = 3 * 3_600_000;
const BEFORE_S = 10;

/** Where playing it begins, in ticks: where it carries on or, after a long break, a little before that, so one is back in the scene. (core, Format.kt; tests/examples/resuming.json) */
export function goesOnFrom(item: any, now = Date.now()): number | undefined {
  const at = carryOn(item);
  return at && now - Date.parse(item.UserData.LastPlayedDate || '') > BREAK_MS ? at - BEFORE_S * TICKS : at;
}

/** Where Next (1) and Previous chapter (-1) go from `at` seconds; undefined in the last one. */
export function chapterFrom(starts: number[], at: number, by: number): number | undefined {
  // Previous goes to the start of this one, or of the one before when this one has only just begun.
  return by > 0 ? starts.find((x) => x > at + 1) : (starts.filter((x) => x < at - 3).pop() ?? 0);
}

/** The name of the chapter that's on at `at` seconds; empty when it has none. */
export function chapterAt(s: Pick<OverlayState, 'chapters' | 'chapterNames'>, at: number): string {
  return (s.chapterNames?.[s.chapters.filter((x) => x <= at).length - 1] ?? '').trim();
}

/** The chapters as the server has them, for the timeline. */
export function chaptersOf(item: any): Pick<OverlayState, 'chapters' | 'chapterNames'> {
  const list: any[] = item.Chapters || [];
  return { chapters: list.map((c) => (c.StartPositionTicks || 0) / TICKS), chapterNames: list.map((c) => String(c.Name || '')) };
}

let notes = 0;
/** A short note over the video (OverlayState.notice). Each is one of its own, two in the same moment too. */
export const noteOf = (text: string) => ({ text, id: ++notes });

/** The controls' state before a video has loaded. `extra` is what one player adds or changes. */
export function blankState(extra: Partial<OverlayState> = {}): OverlayState {
  return {
    loading: true,
    opening: true,
    title: '',
    position: 0,
    duration: 0,
    paused: false,
    buffering: false,
    volume: 100,
    muted: false,
    fullscreen: false,
    tracks: [],
    chapters: [],
    props: { ...PLAYER_DEFAULTS },
    ...extra,
  };
}

/** The title line and the line under it: "Show" over "S1 · E2  Episode" for an episode. */
export function titles(item: any): { title: string; subtitle?: string } {
  if (item.Type === 'Episode') {
    const code = item.ParentIndexNumber != null && item.IndexNumber != null ? `S${item.ParentIndexNumber} · E${item.IndexNumber}` : '';
    return { title: item.SeriesName || item.Name, subtitle: [code, item.Name].filter(Boolean).join(' · ') };
  }
  return { title: item.Name, subtitle: item.ProductionYear ? String(item.ProductionYear) : undefined };
}

/** What a player can show before the server has answered: the titles, the artwork and the length, from an item a screen already has. */
export function previewOf(server: string, item: any): PlayPreview {
  const own = item.BackdropImageTags?.[0];
  const parent = item.ParentBackdropItemId && item.ParentBackdropImageTags?.[0];
  const [id, tag] = own ? [item.Id, own] : parent ? [item.ParentBackdropItemId, parent] : [];
  return {
    ...titles(item),
    // The same address the title page uses (src/api/jellyfin.ts), so it's usually here already.
    backdrop: tag ? `${server}/Items/${id}/Images/Backdrop?tag=${encodeURIComponent(tag)}&quality=90&maxWidth=1920` : undefined,
    duration: (item.RunTimeTicks ?? 0) / TICKS,
  };
}

/**
 * The video's own file for the controls, which make the timeline's pictures of it when the server hasn't
 * (src/overlay/stills.ts). Not one the server gets from elsewhere itself, as it passes that on only as a whole; nor one
 * in Dolby Vision's own colours, which are green and purple to any other decoder.
 */
export function fileForStills(source: any, url: string): string | undefined {
  const video = (source?.MediaStreams || []).find((x: any) => x.Type === 'Video');
  return video && !source.IsRemote && video.VideoRangeType !== 'DOVI' ? url : undefined;
}

/**
 * The trickplay thumbnails for this version of the video (Jellyfin 10.9+): the
 * smallest size at least 320px wide. Undefined when the server hasn't made any.
 */
export function trickplayFor(item: any, sourceId: string) {
  const all = item?.Trickplay;
  if (!all || typeof all !== 'object') return undefined;
  const plain = (id: string) => id.replace(/-/g, '').toLowerCase();
  const key = Object.keys(all).find((k) => plain(k) === plain(String(sourceId)));
  const byWidth = key ? all[key] : undefined;
  if (!byWidth || typeof byWidth !== 'object') return undefined;
  const widths = Object.keys(byWidth)
    .map(Number)
    .filter((w) => w > 0)
    .sort((a, b) => a - b);
  const width = widths.find((w) => w >= 320) ?? widths[widths.length - 1];
  const t = width ? byWidth[width] : undefined;
  if (!(t?.ThumbnailCount > 0 && t.Interval > 0 && t.TileWidth > 0 && t.TileHeight > 0 && t.Width > 0 && t.Height > 0)) return undefined;
  return {
    sourceId: key!,
    width,
    view: { width: t.Width, height: t.Height, cols: t.TileWidth, rows: t.TileHeight, count: t.ThumbnailCount, interval: t.Interval },
  };
}
