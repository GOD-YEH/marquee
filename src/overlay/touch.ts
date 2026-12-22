// What fingers do on the picture (docs/STANDARDS.md §8), as on Android (player/Touch.kt). A tap shows the
// controls or hides them. A double tap on the left or right third goes 10 s back or ahead, and every tap
// after it 10 s more; in the middle it's full screen. A sideways drag moves through the video. Two fingers
// make the picture fill the screen, or fit it back in.
import { useRef, type PointerEvent, type RefObject } from 'react';
import type { Scrub } from './Timeline';

/** Two taps this close together, in time and place, are a double one. */
const DOUBLE_MS = 300;
const NEAR = 60;
/** A finger that stays down longer isn't tapping. */
const LONG_MS = 500;
/** How far a finger goes before it's a drag. */
const SLOP = 10;
/** The system's own gestures start this close to the edges: back from the sides, the bars from above and below. */
const EDGE = 16;
/** Dragging across the whole picture is ten minutes, or all of something shorter. */
const ACROSS = { least: 60, most: 600 };
/** How far two fingers spread or close before the picture fills or fits. */
const PINCH = 1.12;

type Side = 'left' | 'right';
interface Point {
  x: number;
  y: number;
}

/** One finger's drag, or two fingers'. What it does is decided once, as it starts. */
interface Gesture extends Point {
  id: number;
  at: number;
  atEdge: boolean;
  wasVisible: boolean;
  kind?: 'seek' | 'pinch' | 'nothing';
  /** Seeking: where the finger was when that was decided, so nothing jumps, and the time then. */
  fromX: number;
  time: number;
  /** Pinching: how far apart the fingers were when the picture last changed. */
  apart: number;
}

export function usePictureTouch(o: {
  visible: boolean;
  duration: number;
  /** The settings sheet is open: a tap closes it, and nothing else happens. */
  sheet: boolean;
  scrub: RefObject<Scrub>;
  show: () => void;
  hide: () => void;
  closeSheet: () => void;
  seek: (side: Side) => void;
  fullscreen: () => void;
  fill: (on: boolean) => void;
}) {
  const now = useRef(o);
  now.current = o;
  const fingers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture>();
  const taps = useRef<{ last?: { at: number; x: number }; seeking?: { side: Side; until: number }; timer?: number }>({});

  const apart = () => {
    const [a, b] = [...fingers.current.values()];
    return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  const tap = (x: number, width: number, wasVisible: boolean) => {
    const t = taps.current;
    const at = Date.now();
    const side: Side | undefined = x < width / 3 ? 'left' : x > (width * 2) / 3 ? 'right' : undefined;
    const seek = (to: Side) => {
      t.seeking = { side: to, until: at + 900 };
      now.current.seek(to);
    };
    window.clearTimeout(t.timer);
    if (side && t.seeking?.side === side && at < t.seeking.until) return seek(side);
    t.seeking = undefined;
    if (t.last && at - t.last.at < DOUBLE_MS && Math.abs(x - t.last.x) < NEAR) {
      t.last = undefined;
      return side ? seek(side) : now.current.fullscreen();
    }
    t.last = { at, x };
    // Hiding them waits, in case it's the first of two taps.
    t.timer = window.setTimeout(() => {
      if (now.current.sheet) now.current.closeSheet();
      else if (wasVisible) now.current.hide();
      else now.current.show();
    }, DOUBLE_MS);
  };

  const done = (e: PointerEvent, finished: boolean) => {
    if (e.pointerType !== 'touch') return;
    fingers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g || fingers.current.size) return;
    gesture.current = undefined;
    if (g.kind === 'seek') {
      // The system took the finger over (a notification, a gesture): the video stays where it was.
      now.current.scrub.current?.end(finished);
      now.current.show();
    } else if (!g.kind && finished && Date.now() - g.at < LONG_MS) {
      const r = e.currentTarget.getBoundingClientRect();
      tap(e.clientX - r.left, r.width, g.wasVisible);
    }
  };

  return {
    onPointerDown(e: PointerEvent) {
      if (e.pointerType !== 'touch') return;
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const g = gesture.current;
      if (g && fingers.current.size === 2) {
        if (g.kind === 'seek') return;
        g.kind = 'pinch';
        g.apart = apart();
      } else if (fingers.current.size === 1) {
        const r = e.currentTarget.getBoundingClientRect();
        const [x, y] = [e.clientX - r.left, e.clientY - r.top];
        const atEdge = x < EDGE || y < EDGE || x > r.width - EDGE || y > r.height - EDGE;
        gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: Date.now(), atEdge, wasVisible: now.current.visible, fromX: 0, time: 0, apart: 0 };
      }
    },
    onPointerMove(e: PointerEvent) {
      const g = gesture.current;
      if (!g || !fingers.current.has(e.pointerId)) return;
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const { duration, sheet, scrub, fill } = now.current;
      if (g.kind === 'pinch') {
        const d = apart();
        if (!d || !g.apart || (d < g.apart * PINCH && d > g.apart / PINCH)) return;
        fill(d > g.apart);
        g.apart = d;
        return;
      }
      if (e.pointerId !== g.id || !scrub.current) return;
      if (!g.kind && Math.hypot(e.clientX - g.x, e.clientY - g.y) > SLOP) {
        g.kind = !g.atEdge && !sheet && duration > 0 && Math.abs(e.clientX - g.x) > Math.abs(e.clientY - g.y) ? 'seek' : 'nothing';
        g.fromX = e.clientX;
        g.time = scrub.current.now();
      }
      if (g.kind !== 'seek') return;
      const across = Math.min(Math.max(duration, ACROSS.least), ACROSS.most);
      scrub.current.to(g.time + ((e.clientX - g.fromX) / e.currentTarget.clientWidth) * across);
    },
    onPointerUp: (e: PointerEvent) => done(e, true),
    onPointerCancel: (e: PointerEvent) => done(e, false),
  };
}
