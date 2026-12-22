// Pieces for things that move (docs/STANDARDS.md §2.6; the lengths and curves are in motion.css).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Keeps the last `value` for `ms` after it goes away, so what shows it can leave with an animation
 * instead of vanishing: render `shown` while there is one, with a "leaving" class while `leaving`.
 */
export function useExit<T>(value: T | null | undefined, ms: number): { shown?: T; leaving: boolean } {
  const here = value != null;
  const last = useRef<T>();
  if (here) last.current = value;
  const [gone, setGone] = useState(!here);
  useEffect(() => {
    if (here) return setGone(false);
    const t = window.setTimeout(() => {
      last.current = undefined;
      setGone(true);
    }, reducedMotion() ? 0 : ms);
    return () => window.clearTimeout(t);
  }, [here, ms]);
  const shown = here ? value : gone ? undefined : last.current;
  return { shown, leaving: !here && shown !== undefined };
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
 * rather than each choice drawing its own. Put it first in the row (position: relative); the chosen
 * child has the class "on". `on` is the choice, so it knows when to move.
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
      pill.style.opacity = '1';
      pill.style.width = `${el.offsetWidth}px`;
      pill.style.height = `${el.offsetHeight}px`;
      pill.style.transform = `translate(${el.offsetLeft}px, ${el.offsetTop}px)`;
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
