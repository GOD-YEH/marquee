// Same as trickplayFor in electron/playback.ts, which can't be imported into the
// browser build because that file loads Electron. Keep the two in step.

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
