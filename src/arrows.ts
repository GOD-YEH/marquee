// The arrow keys move between the titles on a screen, as on a TV: along a row, and from row to row
// to whatever is nearest. They only take over once something in a row has the keyboard's focus;
// before that they scroll the page as usual.
import { reducedMotion } from './motion';

const STOPS = '.card, .episode, .person, .tile, .dl-row';
/** While several are being chosen, what can be done with them is to the right of every row (components/SelectBar.tsx). */
const BAR = ['.btn', '.icon-btn'].map((b) => `.select-bar:not(.leaving) ${b}:not(:disabled, .away *)`);
const WAY: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Moves the focus for this key press. False when it isn't an arrow key on a title, or there's nothing that way. */
export function moveFocus(e: KeyboardEvent): boolean {
  const way = WAY[e.key];
  const here = document.activeElement as HTMLElement | null;
  if (!way || !here?.matches(STOPS) || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
  const a = here.getBoundingClientRect();
  const [ax, ay] = [a.left + a.width / 2, a.top + a.height / 2];
  const others = [...(here.closest('main')?.querySelectorAll<HTMLElement>(STOPS) ?? [])]
    .filter((el) => el !== here && el.offsetWidth)
    .map((el) => ({ el, r: el.getBoundingClientRect() }));
  let to: HTMLElement | undefined;
  if (way[0]) {
    // Along the row: whatever overlaps it in height, the nearest that way.
    const gap = (r: DOMRect) => (r.left + r.width / 2 - ax) * way[0];
    to = others.filter(({ r }) => r.top < ay && r.bottom > ay && gap(r) > 1).sort((x, y) => gap(x.r) - gap(y.r))[0]?.el;
    if (!to && way[0] > 0 && here.getAttribute('role') === 'checkbox') to = BAR.map((b) => document.querySelector<HTMLElement>(b)).find((b) => b) ?? undefined;
  } else {
    // The nearest row that way, and what's closest in it.
    const gap = (r: DOMRect) => (r.top + r.height / 2 - ay) * way[1];
    const rows = others.filter(({ r }) => (way[1] > 0 ? r.top >= a.bottom - 4 : r.bottom <= a.top + 4));
    const nearest = Math.min(...rows.map(({ r }) => gap(r)));
    const off = (r: DOMRect) => Math.abs(r.left + r.width / 2 - ax);
    to = rows.filter(({ r }) => gap(r) < nearest + 24).sort((x, y) => off(x.r) - off(y.r))[0]?.el;
  }
  if (!to) return false;
  to.focus({ preventScroll: true });
  to.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  return true;
}
