// Which of a frame's styled subtitles move when the controls come up. libass draws every line as
// pieces at fixed places and doesn't say what they are, so this goes by where they are: the lowest
// block of lines moves clear of the controls, and signs and lines further up stay put. No imports,
// so it runs in the subtitle worker (assWorker.ts) and in the tests.

/** What the worker tells the page when there's no font for what the subtitles say. */
export const NO_FONT = 'marquee:no-font';

/** The numbers libass gives for one piece: width, height, x, y, then where its picture is. */
const PIECE = 8;
/** Lines closer together than this belong together, as a part of the picture's height. */
const GAP = 0.06;

/**
 * The pieces with the lowest block moved up by `by` (a part of `height`). Nothing moves when that
 * block is clear of the bottom already, or reaches into the upper half (a sign over the whole picture).
 */
export function liftLowest(pieces: Int32Array, height: number, by: number): Int32Array {
  const rows: { at: number; top: number; bottom: number }[] = [];
  for (let i = 0; i < pieces.length; i += PIECE) if (pieces[i] && pieces[i + 1]) rows.push({ at: i + 3, top: pieces[i + 3], bottom: pieces[i + 3] + pieces[i + 1] });
  rows.sort((a, b) => b.bottom - a.bottom);
  if (!rows.length || rows[0].bottom <= height * (1 - by)) return pieces;
  let top = rows[0].top;
  let count = 0;
  while (count < rows.length && rows[count].bottom + height * GAP >= top) top = Math.min(top, rows[count++].top);
  if (top < height / 2) return pieces;
  const out = Int32Array.from(pieces);
  for (const row of rows.slice(0, count)) out[row.at] -= Math.round(height * by);
  return out;
}
