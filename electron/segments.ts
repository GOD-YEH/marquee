// Skipping parts of a video (docs/STANDARDS.md §8 "Skipping"): Jellyfin's media segments
// (intros, recaps, previews, commercials and credits, from the server's segment providers) and
// what to do in each, as chosen in Settings › Skipping. Shared by mpv's side (electron/playback.ts)
// and the in-page player (src/web/player.ts); Android has the same rules in core/Playback.kt.

export type SegmentType = 'Intro' | 'Recap' | 'Preview' | 'Commercial' | 'Outro';
export const SEGMENT_TYPES: SegmentType[] = ['Intro', 'Recap', 'Preview', 'Commercial', 'Outro'];

/** Show a Skip button, skip by itself, or leave it alone. */
export type SkipMode = 'button' | 'auto' | 'off';
export type SkipPrefs = Partial<Record<SegmentType, SkipMode>>;

/** Settings rows, in order: what a segment is called there. */
export const SEGMENT_NAMES: Record<SegmentType, string> = {
  Intro: 'Intros',
  Recap: 'Recaps',
  Preview: 'Previews',
  Commercial: 'Commercials',
  Outro: 'Credits',
};

const NOUN: Record<SegmentType, string> = { Intro: 'Intro', Recap: 'Recap', Preview: 'Preview', Commercial: 'Commercial', Outro: 'Credits' };
export const skipLabel = (t: SegmentType) => `Skip ${NOUN[t]}`;
export const skippedLabel = (t: SegmentType) => `Skipped ${NOUN[t]}`;

export const skipMode = (prefs: SkipPrefs | undefined, t: SegmentType): SkipMode => prefs?.[t] ?? 'button';

export const SKIP_LABELS: Record<SkipMode, string> = { button: 'Show Skip Button', auto: 'Skip Automatically', off: 'Don’t Skip' };

/** What's chosen, in a word: what goes for all of them, or that they differ. */
export function skipSummary(prefs: SkipPrefs | undefined): string {
  const modes = new Set(SEGMENT_TYPES.map((t) => skipMode(prefs, t)));
  return modes.size > 1 ? 'Custom' : SKIP_LABELS[[...modes][0]];
}

/** A part of the video, in seconds. */
export interface Segment {
  type: SegmentType;
  start: number;
  end: number;
}

const TICKS = 10_000_000;

/** The server's segments (`/MediaSegments/{id}`) that Marquee knows, in order, with no empty ones. */
export function segmentsFrom(items: { Type?: string; StartTicks?: number; EndTicks?: number }[] | undefined): Segment[] {
  return (items || [])
    .filter((x) => SEGMENT_TYPES.includes(x.Type as SegmentType) && (x.EndTicks ?? 0) > (x.StartTicks ?? 0))
    .map((x) => ({ type: x.Type as SegmentType, start: (x.StartTicks ?? 0) / TICKS, end: (x.EndTicks ?? 0) / TICKS }))
    .sort((a, b) => a.start - b.start);
}

export const segmentKey = (s: Segment) => `${s.type}@${s.start}`;

/** Credits that run to the end, so skipping them means the next episode or nothing. */
const toTheEnd = (s: Segment, duration: number) => duration > 0 && s.end >= duration - 10;

/**
 * What the player does at `t` seconds:
 * - `button`: show Skip (Intro, Recap…); pressing it goes to the segment's end.
 * - `auto`: skip it now, once (`done` holds the segments already skipped, so going back into one
 *   shows its button instead of skipping again).
 * - `next`: show Up Next. From the credits when they run to the end, else the last 30 seconds.
 * - `auto-next`: credits set to skip by themselves, with an episode after: play it now.
 */
export type SegmentAction =
  | { kind: 'none' }
  | { kind: 'button'; seg: Segment }
  | { kind: 'auto'; seg: Segment }
  | { kind: 'next' }
  | { kind: 'auto-next'; seg: Segment };

export function segmentAt(
  t: number,
  duration: number,
  segs: Segment[],
  prefs: SkipPrefs | undefined,
  hasNext: boolean,
  done: ReadonlySet<string>,
): SegmentAction {
  for (const seg of segs) {
    // The last second of a segment isn't worth a button.
    if (t < seg.start || t >= seg.end - 1) continue;
    const mode = skipMode(prefs, seg.type);
    if (mode === 'off') continue;
    if (seg.type === 'Outro' && toTheEnd(seg, duration)) {
      if (!hasNext) continue; // nothing after them to skip to
      if (mode === 'auto' && !done.has(segmentKey(seg))) return { kind: 'auto-next', seg };
      return { kind: 'next' };
    }
    if (mode === 'auto' && !done.has(segmentKey(seg))) return { kind: 'auto', seg };
    return { kind: 'button', seg };
  }
  // No credits marked to the end, or they're set to Off: Up Next for the last 30 seconds.
  if (hasNext && duration > 120 && t >= duration - 30 && t < duration) return { kind: 'next' };
  return { kind: 'none' };
}
