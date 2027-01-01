// Which screens are open, and moving between them (docs/STANDARDS.md §7). Opening a screen puts it on
// top of the last one; going back takes it off. On the web each step is a page of the browser's
// history too, so its Back and Forward buttons do the same.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { stillThere, topScreen } from './beside';
import type { Route } from './ctx';
import { reducedMotion } from './motion';
import { IS_WEB } from './platform';
import { transition, type Step } from './transition';
import { initialStack, pushStack, replaceStack, stepsBack } from './web/routes';

/** What sets a screen apart from others of its kind that have the same id, or none. */
const which = (r: Route) => (r.name === 'detail' ? r.seasonId : r.name === 'settings' ? r.page : undefined) ?? '';
/** A screen's identity: two routes with the same one are the same screen. */
export const routeKey = (r: Route) => [r.name, 'id' in r ? r.id : '', which(r)].join(':');
const same = (a: Route, b: Route) => routeKey(a) === routeKey(b);
/** Whether `a` is what's left of `b` after going back some screens. */
const under = (a: Route[], b: Route[]) => a.length < b.length && a.every((r, i) => same(r, b[i]));

const isPlace = (r: Route) => r.name !== 'detail' && r.name !== 'person' && !(r.name === 'library' && r.inside) && !(r.name === 'settings' && r.page);
/** Where in the stack the place is that the screen on top belongs to: the nearest one at or under it. */
export const placeAt = (stack: Route[]) => Math.max(0, stack.map(isPlace).lastIndexOf(true));

/** The places in the phone's tab bar. */
const TABS = new Set<Route['name']>(['home', 'libraries', 'search', 'favorites', 'downloads']);
export const isTab = (r: Route) => TABS.has(r.name);
export const tabAt = (stack: Route[]) => Math.max(0, stack.map(isTab).lastIndexOf(true));

/** Phone-sized: the tab bar is showing (styles.css, "Phones"). */
export const isPhone = () => matchMedia('(max-width: 719px)').matches;

/** The screen on top, and the artwork on it that a card can turn into. */
/** How far down its page something is. */
const topOf = (el: Element) => el.getBoundingClientRect().top + window.scrollY;
const artOnTop = () => topScreen()?.querySelector('[data-art-target]');

/** How long to wait for a screen that was put away to be tall enough to scroll back to where it was. */
const RESTORE_MS = 4000;

export function useNavigation() {
  const [stack, setStack] = useState<Route[]>(() => (IS_WEB ? initialStack() : [{ name: 'home' }]));
  /** The stack as it is about to be: a second click builds on the first even before it's drawn. */
  const now = useRef(stack);
  /** Per screen: how far down it was, and where on it the row was that the next one was opened from; the artwork on it that the next one was opened from, what had the focus then, and how it was opened itself. */
  const scrolls = useRef<number[]>([]);
  const rows = useRef<({ row: WeakRef<Element>; at: number } | undefined)[]>([]);
  const openers = useRef<(WeakRef<Element> | undefined)[]>([]);
  const focused = useRef<(WeakRef<Element> | undefined)[]>([]);
  const steps = useRef<Step[]>([]);
  const returning = useRef(false);

  const show = useCallback((next: Route[], step: Step, from?: Element | null, animated = true) => {
    const cur = now.current;
    // The browser's history hands back copies; the screens that stay keep their own, so they needn't redraw.
    next = next.map((r, i) => (cur[i] && same(cur[i], r) ? cur[i] : r));
    const back = under(next, cur);
    if (back) {
      // The way back is the way it came, the other way round.
      from = artOnTop();
    } else {
      scrolls.current[cur.length - 1] = window.scrollY;
      openers.current[cur.length - 1] = from ? new WeakRef(from) : undefined;
      focused.current[cur.length - 1] = document.activeElement ? new WeakRef(document.activeElement) : undefined;
      steps.current[next.length - 1] = step;
      const row = (from ?? document.activeElement)?.closest('main section');
      rows.current[cur.length - 1] = row ? { row: new WeakRef(row), at: topOf(row) } : undefined;
    }
    const opener = back ? openers.current[next.length - 1]?.deref() : undefined;
    returning.current = back;
    now.current = next;
    const update = () => {
      flushSync(() => setStack(now.current));
      // The keyboard starts from the new screen, or from what was opened when coming back to it.
      const top = topScreen();
      if (top && !top.contains(document.activeElement)) {
        const was = back ? [opener, focused.current[next.length - 1]?.deref()] : [];
        const el = was.map((el) => stillThere(el as HTMLElement | undefined)).find(Boolean)?.closest<HTMLElement>('[tabindex], button');
        (el && top.contains(el) ? el : top).focus({ preventScroll: true });
      }
    };
    if (animated) transition(step, update, { from, opener, to: () => (back ? opener : artOnTop()) });
    else update();
  }, []);

  const toTop = useCallback(() => window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }), []);

  /** Takes off every screen above `at`. */
  const backTo = useCallback(
    (at: number) => {
      const s = now.current;
      const n = s.length - 1 - at;
      if (n <= 0 || at < 0) return;
      // On the web that is the browser's Back, if it leads there (popstate below); a page opened from
      // a link has nothing of ours behind it.
      if (IS_WEB && stepsBack() >= n) return history.go(-n);
      const next = s.slice(0, at + 1);
      if (IS_WEB) replaceStack(next);
      show(next, n === 1 && steps.current[s.length - 1] === 'tab' ? 'tab' : 'back');
    },
    [show],
  );
  const back = useCallback(() => backTo(now.current.length - 2), [backTo]);

  const open = useCallback(
    (next: Route[], step: Step, from?: Element | null) => {
      if (IS_WEB) pushStack(next);
      show(next, step, from);
    },
    [show],
  );

  const go = useCallback(
    (r: Route, from?: Element | null) => {
      const s = now.current;
      // Already on this screen (its button clicked again): back to the top of it.
      if (same(s[s.length - 1], r)) return toTop();
      if (r.name === 'home') open([r], 'tab');
      else open([...s, r], 'in', from);
    },
    [open, toTop],
  );

  /** Says so when that's where you are already, at the top of it. */
  const place = useCallback(
    (r: Route): 'here' | void => {
      const s = now.current;
      const phone = isPhone() && TABS.has(r.name);
      const at = phone ? tabAt(s) : placeAt(s);
      // The place you're in: back to its own page, or to the top of that.
      if (same(s[at], r)) {
        if (at < s.length - 1) return backTo(at);
        return window.scrollY > 0 ? toTop() : 'here';
      }
      if (r.name === 'home') open([r], 'tab');
      // On a phone a place opens over Home, so Back returns Home. Elsewhere Back goes to where you were.
      else open(phone ? [{ name: 'home' }, r] : [...s, r], 'tab');
    },
    [open, toTop, backTo],
  );

  /** Fills in what an address doesn't say: a library's name and kind. */
  const fill = useCallback((better: (r: Route) => Route) => {
    const next = now.current.map(better);
    if (next.every((r, i) => r === now.current[i])) return;
    now.current = next;
    if (IS_WEB) replaceStack(next);
    setStack(next);
  }, []);

  // Web: the browser's Back and Forward buttons (and Esc, through back()) move through the saved stacks.
  useEffect(() => {
    if (!IS_WEB) return;
    history.scrollRestoration = 'manual';
    if (!history.state?.stack) replaceStack(now.current);
    const onPop = (e: PopStateEvent) => {
      const next: Route[] | undefined = e.state?.stack;
      if (!Array.isArray(next) || !next.length) return;
      const s = now.current;
      // The same screens: only the player over them came or went (web/routes.ts).
      if (next.length === s.length && next.every((r, i) => same(r, s[i]))) return;
      // One screen back or forward goes the way that screen was opened; anything else is another place.
      const way = under(next, s) ? 'back' : under(s, next) ? 'in' : 'tab';
      const opened = steps.current[Math.max(s.length, next.length) - 1];
      // Safari and Android slide the page along with a back swipe themselves.
      show(next, Math.abs(next.length - s.length) === 1 && opened === 'tab' ? 'tab' : way, undefined, !e.hasUAVisualTransition);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [show]);

  // New screens open at the top; going back returns to where that screen was scrolled. One that was
  // put away for a while loads again first, and gets there once it's tall enough.
  useLayoutEffect(() => {
    let y = returning.current ? (scrolls.current[stack.length - 1] ?? 0) : 0;
    // The row it was opened from is where it was, also when another has come or gone above it meanwhile.
    const from = returning.current ? rows.current[stack.length - 1] : undefined;
    const row = from?.row.deref();
    if (from && row?.isConnected) y += topOf(row) - from.at;
    window.scrollTo({ top: y });
    if (y < 1 || Math.abs(window.scrollY - y) < 2) return;
    const top = topScreen();
    if (!top) return;
    const watch = new ResizeObserver(() => {
      window.scrollTo({ top: y });
      if (Math.abs(window.scrollY - y) < 2) stop();
    });
    const stop = () => {
      watch.disconnect();
      window.clearTimeout(timer);
      for (const ev of ['wheel', 'touchstart', 'pointerdown', 'keydown']) window.removeEventListener(ev, stop);
    };
    const timer = window.setTimeout(stop, RESTORE_MS);
    for (const ev of ['wheel', 'touchstart', 'pointerdown', 'keydown']) window.addEventListener(ev, stop, { passive: true });
    watch.observe(top);
    return stop;
  }, [stack]);

  return { stack, go, back, place, fill };
}
