// Pieces for things that move (docs/STANDARDS.md §2.6; the lengths and curves are in motion.css).
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

type Length = `--t-${string}`;
/** What has been looked up: none of it changes while the app runs. */
const tokens = new Map<string, string>();

/** A length (in milliseconds) or a curve from motion.css, for what's started or waited for from here. */
export function motionToken(name: Length): number;
export function motionToken(name: `--ease-${string}` | '--lively'): string;
export function motionToken(name: string) {
  let v = tokens.get(name);
  if (!v) {
    v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    tokens.set(name, v);
  }
  return name.startsWith('--t-') ? parseFloat(v) * 1000 : v;
}

/**
 * Calls `then`, at once or when the page change that's running is over, and returns how to call that off. What takes
 * part in a change has to be there until its end (styles.css, "Between screens").
 */
export function whenStill(then: () => void): () => void {
  let t = 0;
  const look = () => {
    if (document.documentElement.dataset.nav) t = window.setTimeout(look, 50);
    else then();
  };
  look();
  return () => window.clearTimeout(t);
}

/**
 * Keeps the last `value` for as long as `takes` says after it goes away, so what shows it can leave with an animation
 * instead of vanishing: render `shown` while there is one, with a "leaving" class while `leaving`.
 */
export function useExit<T>(value: T | null | undefined, takes: Length): { shown?: T; leaving: boolean } {
  const here = value != null;
  // Kept outside the state, which lags a render behind when something opens and closes at once.
  const last = useRef<T>();
  if (here) last.current = value;
  const [, redraw] = useState(0);
  useEffect(() => {
    if (here || last.current === undefined) return;
    let stop: (() => void) | undefined;
    const t = window.setTimeout(() => {
      stop = whenStill(() => {
        last.current = undefined;
        redraw((n) => n + 1);
      });
    }, motionToken(takes));
    return () => {
      window.clearTimeout(t);
      stop?.();
    };
  }, [here, takes]);
  return { shown: last.current, leaving: !here && last.current !== undefined };
}

/**
 * What's in `ref` was replaced (another season's episodes, another filter's titles) when `key` changes: what was
 * there fades where it was, and the new comes in as that goes.
 */
export function useSwap(ref: RefObject<HTMLElement | null>, key: unknown) {
  const was = useRef(key);
  const watched = useRef<HTMLElement | null>(null);
  const changes = useRef<MutationObserver>();
  useLayoutEffect(() => {
    const box = ref.current;
    // What React has just taken out of it. Only the browser can still tell.
    const gone = changes.current?.takeRecords().flatMap((r) => [...r.removedNodes]) ?? [];
    const same = box === watched.current;
    if (!same) {
      changes.current?.disconnect();
      changes.current = box ? new MutationObserver(() => undefined) : undefined;
      if (box) changes.current!.observe(box, { childList: true });
      watched.current = box;
    }
    const first = was.current === undefined;
    if (was.current === key) return;
    was.current = key;
    if (first || !box?.offsetWidth || !box.animate) return;
    if (same && gone.length) fadeAway(gone, box);
    const from = reducedMotion() ? { opacity: 0 } : { opacity: 0, transform: 'translateY(8px)' };
    box.animate([from, {}], { duration: motionToken('--t-slow'), delay: motionToken('--t-gap'), easing: motionToken('--ease-out'), fill: 'backwards' });
  });
  useEffect(() => () => changes.current?.disconnect(), []);
}

/** Shows what was in `box` over it once more, as far as the window goes, and lets it fade. */
function fadeAway(gone: Node[], box: HTMLElement) {
  const last = box.cloneNode(false) as HTMLElement;
  last.append(...gone);
  last.inert = true;
  Object.assign(last.style, {
    position: 'absolute',
    margin: '0',
    left: `${box.offsetLeft}px`,
    top: `${box.offsetTop}px`,
    width: `${box.offsetWidth}px`,
    height: `${Math.max(0, innerHeight - box.getBoundingClientRect().top)}px`,
    overflow: 'clip',
  });
  // It was dimmed already if the new took its time.
  const now = getComputedStyle(box).opacity;
  box.after(last);
  last.animate([{ opacity: now }, { opacity: 0 }], { duration: motionToken('--t-press'), fill: 'forwards' }).onfinish = () => last.remove();
}

type Places = Map<HTMLElement, { at: DOMRect; part?: string }>;
/** What has gone from its list and is still fading there. */
const going = new WeakSet<Element>();
const placesIn = (box: HTMLElement): Places =>
  new Map(([...box.children] as HTMLElement[]).filter((el) => !going.has(el)).map((el) => [el, { at: el.getBoundingClientRect(), part: el.dataset.part }]));

/** Lets what has gone from a list fade where it was, out of the way of the rest. */
function seeOff(el: HTMLElement, at: DOMRect, box: HTMLElement) {
  const b = box.getBoundingClientRect();
  going.add(el);
  el.inert = true;
  Object.assign(el.style, {
    position: 'absolute',
    margin: '0',
    scrollSnapAlign: 'none',
    left: `${at.left - b.left + box.scrollLeft}px`,
    top: `${at.top - b.top + box.scrollTop}px`,
    width: `${at.width}px`,
    height: `${at.height}px`,
  });
  box.append(el);
  el.animate([{}, { opacity: 0 }], { duration: motionToken('--t-press'), fill: 'forwards' }).onfinish = () => el.remove();
}

/**
 * What's in `ref` (which has a position in CSS) makes room when something in it comes, goes or changes places.
 * What goes is gone first, then what stays slides to where it is now, and what's new shows once there's room:
 * words over words are a blur. `what` says what's in it, in order. One whose `data-part` changed (a download
 * that's done) goes and comes, so it doesn't travel across the others.
 */
export function useRoom(ref: RefObject<HTMLElement | null>, what: string) {
  const was = useRef(what);
  const before = useRef<Places>();
  // Where everything is just before it changes: while drawing, since React offers no later moment.
  if (was.current !== what && ref.current?.offsetWidth) before.current ??= placesIn(ref.current);
  useLayoutEffect(() => {
    const from = before.current;
    was.current = what;
    before.current = undefined;
    const box = ref.current;
    if (!from?.size || !box?.offsetWidth || !box.animate) return;
    const seen = (r: DOMRect) => r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight;
    const calm = reducedMotion();
    const to = placesIn(box);
    const stays = (el: HTMLElement) => {
      const [was, is] = [from.get(el), to.get(el)];
      return !!was && !!is && was.part === is.part;
    };
    let moved = false;
    for (const [el, { at }] of to) {
      const old = stays(el) && !calm ? from.get(el)!.at : at;
      const [x, y] = [old.left - at.left, old.top - at.top];
      if ((!x && !y) || (!seen(old) && !seen(at))) continue;
      moved = true;
      el.animate([{ transform: `translate(${x}px, ${y}px)` }, {}], { duration: motionToken('--t-slow'), delay: motionToken('--t-gap'), easing: motionToken('--ease-move'), fill: 'backwards' });
    }
    const wait: OptionalEffectTiming = { delay: moved ? motionToken('--t-base') : 0, fill: 'backwards' };
    for (const [el, { at }] of to) {
      if (stays(el) || !seen(at)) continue;
      const own = el.getAnimations(); // it arrives in a way of its own
      if (own.length) own.forEach((a) => a.effect?.updateTiming(wait));
      else el.animate([{ opacity: 0 }, {}], { duration: motionToken('--t-base'), ...wait });
    }
    if (!calm) for (const [el, { at }] of from) if (!stays(el) && seen(at)) seeOff(to.has(el) ? (el.cloneNode(true) as HTMLElement) : el, at, box);
  }, [ref, what]);
}

/**
 * An icon acts out what it does: it goes the way it sends you (`to`, a turn or a few pixels) and springs back.
 * `part` is the part of it that does, when not all of it.
 */
export function act(button: Element | null | undefined, to: { rotate: string } | { translate: string }, part = 'svg') {
  const icon = button?.querySelector(part);
  if (!icon?.animate || reducedMotion()) return;
  const rest = 'rotate' in to ? { rotate: '0deg' } : { translate: '0 0' };
  icon.animate(
    [
      { ...rest, easing: motionToken('--ease-out') },
      { ...to, offset: 0.2, easing: motionToken('--lively') },
      rest,
    ] as Keyframe[],
    { duration: motionToken('--t-slow') + motionToken('--t-base') },
  );
}

/** Something that comes after what it belongs to: it fades in once that's nearly there (`after`, in milliseconds), and moves in from `from`. */
export function enter(el: Element | null | undefined, from: string, after: number) {
  el?.animate?.([{ opacity: 0, ...(reducedMotion() ? {} : { translate: from }) }, {}], {
    duration: motionToken('--t-slow'),
    delay: after,
    easing: motionToken('--ease-out'),
    fill: 'backwards',
  });
}

/** Whether `on` has been true for `ms` now: for a spinner that shouldn't flash up over every short wait. */
export function useHeld(on: boolean, ms: number) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!on) return setHeld(false);
    const t = window.setTimeout(() => setHeld(true), ms);
    return () => window.clearTimeout(t);
  }, [on, ms]);
  return on && held;
}

/**
 * One highlight for a row of choices (tabs, a segmented control) that glides to the chosen one,
 * rather than each choice drawing its own, and stretches on the way (motion.css). Put it first in the
 * row (position: relative); the chosen child has the class "on". `on` is the choice, so it knows when
 * to move.
 */
export function Glide({ on, className = '' }: { on: unknown; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  useLayoutEffect(() => {
    const pill = ref.current!;
    const row = pill.parentElement!;
    const place = (glide: boolean) => {
      const el = row.querySelector<HTMLElement>(':scope > .on');
      // Nothing chosen, or the row isn't on screen: there's no place to be.
      if (!el?.offsetWidth) {
        pill.style.opacity = '0';
        placed.current = false;
        return;
      }
      if (!glide) pill.style.transition = 'none';
      pill.classList.toggle('back', el.offsetLeft < pill.offsetLeft);
      pill.style.opacity = '1';
      pill.style.left = `${el.offsetLeft}px`;
      pill.style.right = `calc(100% - ${el.offsetLeft + el.offsetWidth}px)`;
      pill.style.top = `${el.offsetTop}px`;
      pill.style.height = `${el.offsetHeight}px`;
      if (!glide) {
        void pill.offsetWidth; // take effect before transitions come back
        pill.style.transition = '';
      }
      placed.current = true;
    };
    place(placed.current);
    // The row changed size (a window resize, a screen shown again): follow at once.
    let width = row.offsetWidth;
    const watch = new ResizeObserver(() => {
      if (row.offsetWidth === width) return;
      width = row.offsetWidth;
      place(false);
    });
    watch.observe(row);
    return () => watch.disconnect();
  }, [on]);
  return <span ref={ref} className={`glide ${className}`} aria-hidden="true" />;
}
