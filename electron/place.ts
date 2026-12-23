// Where a window goes: sums only, so they can be tested without one.
import type { Point, Rectangle } from 'electron';

const between = (least: number, at: number, most: number) => Math.max(least, Math.min(at, most));

/** `b` moved, and made smaller if it has to be, until all of it is in `area`. */
export function within(b: Rectangle, area: Rectangle): Rectangle {
  const width = Math.min(b.width, area.width);
  const height = Math.min(b.height, area.height);
  return { x: between(area.x, b.x, area.x + area.width - width), y: between(area.y, b.y, area.y + area.height - height), width, height };
}

/** A place in a picture's shape (`ratio`): as wide as `b` if `area` has room for that, and centred where `b` is. */
export function inShape(b: Rectangle, ratio: number, area: Rectangle): Rectangle {
  const width = Math.min(b.width, area.width, Math.round(area.height * ratio));
  const height = Math.min(area.height, Math.round(width / ratio));
  return within({ x: Math.round(b.x + (b.width - width) / 2), y: Math.round(b.y + (b.height - height) / 2), width, height }, area);
}

/** A window as big as the screen, shown as if it were smaller. */
export interface Shown {
  /** The part of it that shows. AppKit counts y up from its bottom. */
  clip: Rectangle;
  /** How large it is: 1 is its own size. */
  scale: number;
  /** How far the lower left corner of that part is from the screen's. */
  at: Point;
}

/**
 * How a page that fills `full` has to be shown so that it looks like the one of a window at `frame`: both have a picture
 * in the shape `ratio` in their middle, as large as it can be. Null when the window has more room around its picture
 * than the screen has, which can't be shown.
 */
export function shownAs(frame: Rectangle, full: Rectangle, ratio: number): Shown | null {
  const picture = (r: Rectangle) => Math.min(r.width, r.height * ratio);
  const scale = picture(frame) / picture(full);
  const width = frame.width / scale;
  const height = frame.height / scale;
  if (width > full.width + 1 || height > full.height + 1) return null;
  return {
    clip: { x: (full.width - width) / 2, y: (full.height - height) / 2, width, height },
    scale,
    at: corner(frame, full),
  };
}

/** The same without a picture to go by: the page is in the upper left corner, as large as it would be in the window at `frame`. */
export const cornerOf = (frame: Rectangle, full: Rectangle): Shown => ({
  clip: { x: 0, y: full.height - frame.height, width: frame.width, height: frame.height },
  scale: 1,
  at: corner(frame, full),
});

const corner = (frame: Rectangle, full: Rectangle): Point => ({ x: frame.x - full.x, y: full.y + full.height - (frame.y + frame.height) });
