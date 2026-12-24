// Into full screen and out of it, one thing at a time: the controls step aside, the picture goes alone, and they come
// back once they're where they belong. Moved while they show they'd jump, since the window has its new size at once.
import { useCallback, useEffect, useRef, useState } from 'react';
import { motionToken } from '../motion';

/** How long after it's there the window may take to get its new size. */
const RESIZE_MS = 250;
/** Nothing came of it (a browser may refuse): the controls are back after this. */
const GIVE_UP_MS = 2500;

/** '' when it isn't; 'gone' when the window is on its way already, and there's no time to fade. */
type Turning = '' | 'aside' | 'gone';

/**
 * `full`: whether it's in full screen now. `go` sends it there or back, `after` is told when the controls are back.
 * Gives how far it is, and what starts it: `seen` says whether the controls show, and need a moment to go.
 */
export function useTurn(full: boolean, go: () => void, after: () => void): [Turning, (seen: boolean) => void] {
  const [turning, setTurning] = useState<Turning>('');
  /** How it was when it started; none when it isn't on its way. */
  const from = useRef<{ full: boolean; w: number; h: number } | null>(null);
  const now = useRef(full);
  now.current = full;

  const begin = useCallback((how: Turning) => {
    from.current ??= { full: now.current, w: window.innerWidth, h: window.innerHeight };
    setTurning(how);
  }, []);
  const end = useCallback(() => {
    from.current = null;
    setTurning('');
    after();
  }, [after]);
  const turn = useCallback(
    (seen: boolean) => {
      if (from.current) return;
      begin('aside');
      // Until the controls are gone (overlay.css, .turning). The Mac's window waits as long when it was asked itself (electron/main.ts).
      window.setTimeout(go, seen ? motionToken('--t-fast') : 0);
    },
    [begin, go],
  );
  // A Mac's green button and its menu ask the window, not the controls.
  useEffect(() => window.marquee.overlay.onTurning(begin), [begin]);

  useEffect(() => {
    if (!turning) return;
    const t = window.setTimeout(end, GIVE_UP_MS);
    return () => window.clearTimeout(t);
  }, [turning, end]);

  useEffect(() => {
    const at = from.current;
    if (!at || full === at.full) return;
    let raf = 0;
    // Two frames on, everything has its place in the new size and has been drawn there.
    const back = () => {
      cancelAnimationFrame(raf);
      if (from.current === at) raf = requestAnimationFrame(() => (raf = requestAnimationFrame(end)));
    };
    const there = window.innerWidth !== at.w || window.innerHeight !== at.h;
    const wait = window.setTimeout(back, there ? 0 : RESIZE_MS);
    window.addEventListener('resize', back);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(wait);
      window.removeEventListener('resize', back);
    };
  }, [full, end]);

  return [turning, turn];
}
