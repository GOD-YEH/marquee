// What the controls show about the video: its titles, its seek-bar thumbnails and the state the
// controls start from. Plain functions with no Electron or DOM imports, shared by the desktop
// player (playback.ts, mpv) and the web one (src/web/player.ts).

import { PLAYER_DEFAULTS, type OverlayState, type PlayPreview } from './types';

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

/** Jellyfin counts time in ticks of 100 ns. */
export const TICKS = 10_000_000;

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
    return { title: item.SeriesName || item.Name, subtitle: [code, item.Name].filter(Boolean).join('  ') };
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
