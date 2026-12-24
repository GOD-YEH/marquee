// macOS: the window goes from place to place by itself. AppKit's own animation (setBounds(…, true)) stops
// everything else in this process until it's over: what the pages say waits, and the glass behind the player's
// controls with it.
import { screen, systemPreferences, type BrowserWindow, type Rectangle } from 'electron';
import { T_SLOW } from './motion';

/** From here on it hardly moves any more. */
export const NEARLY_THERE_MS = 0.6 * T_SLOW;
/** --ease-move of src/motion.css. */
const MOVE = cubicBezier(0.3, 0, 0.1, 1);

const going = new WeakMap<BrowserWindow, { to: Rectangle; stop: () => void }>();

/** Where the window is, or will be once it's there. */
export const restingBounds = (w: BrowserWindow): Rectangle => going.get(w)?.to ?? w.getBounds();
/** Leaves the window where it is now. */
export const halt = (w: BrowserWindow) => going.get(w)?.stop();

/**
 * Calls `step` with how much of `ms` has gone, 0 to 1, until all of it has. Twice for each picture that a screen with
 * `hz` draws: timers come a few milliseconds late here, and one that's missed shows. Gives what stops it.
 */
export function along(ms: number, hz: number, step: (k: number) => void): () => void {
  const start = performance.now();
  const timer = setInterval(() => {
    const k = Math.min(1, (performance.now() - start) / ms);
    if (k === 1) clearInterval(timer);
    step(k);
  }, 500 / (hz || 60));
  return () => clearInterval(timer);
}

/**
 * Takes the window to `to`, and says whether it's on its way (it may be there already, or go there at once). `then` runs
 * once it's there, or when someone else decided on its size meanwhile; not when another glide takes over.
 */
export function glide(w: BrowserWindow, to: Rectangle, then?: () => void): boolean {
  halt(w);
  let from = w.getBounds();
  const stays = from.x === to.x && from.y === to.y && from.width === to.width && from.height === to.height;
  if (stays || !w.isVisible() || systemPreferences.getAnimationSettings().prefersReducedMotion) {
    if (!stays) w.setBounds(to);
    then?.();
    return false;
  }
  let last = from;
  const stop = () => {
    rest();
    going.delete(w);
  };
  const rest = along(T_SLOW, screen.getDisplayMatching(to).displayFrequency, (k) => {
    if (w.isDestroyed()) return stop();
    const now = w.getBounds();
    if (now.width !== last.width || now.height !== last.height || w.isFullScreen()) {
      stop();
      return then?.();
    }
    // Being dragged: it goes on from where it's held.
    const by = { x: now.x - last.x, y: now.y - last.y };
    if (by.x || by.y) {
      from = moved(from, by);
      going.get(w)!.to = to = moved(to, by);
    }
    w.setBounds(between(from, to, MOVE(k)));
    last = w.getBounds();
    if (k < 1) return;
    stop();
    then?.();
  });
  going.set(w, { to, stop });
  return true;
}

const moved = (r: Rectangle, by: { x: number; y: number }): Rectangle => ({ ...r, x: r.x + by.x, y: r.y + by.y });

/** Between two places, `k` of the way. Each edge goes its own way, so one that stays doesn't tremble. */
export function between(a: Rectangle, b: Rectangle, k: number): Rectangle {
  const mix = (p: number, q: number) => Math.round(p + (q - p) * k);
  const x = mix(a.x, b.x);
  const y = mix(a.y, b.y);
  return { x, y, width: mix(a.x + a.width, b.x + b.width) - x, height: mix(a.y + a.height, b.y + b.height) - y };
}

/** CSS's cubic-bezier(): how far along something is once `t` of its time has gone. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  return (t: number) => {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (at(x1, x2, mid) < t) lo = mid;
      else hi = mid;
    }
    return at(y1, y2, hi);
  };
}
