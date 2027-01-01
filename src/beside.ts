// Where the keyboard goes on when what it was on has left its row, because it was watched or taken off a list: to the
// one beside it. That may have happened while another page was open, or a menu.

/** What was beside the ones that have gone. They may still be in the page for a moment, to fade (`useRoom`). */
const beside = new WeakMap<HTMLElement, WeakRef<HTMLElement> | null>();

/** The page that's being looked at. */
export const topScreen = () => document.querySelector<HTMLElement>('main.screen:not([hidden])');

/** A row had `before` in it, and has `now`. */
export function rowChanged(before: HTMLElement[], now: HTMLElement[]) {
  const there = new Set(now);
  before.forEach((el, i) => {
    if (there.has(el)) return;
    const next = [...before.slice(i + 1), ...before.slice(0, i).reverse()].find((o) => there.has(o));
    beside.set(el, next ? new WeakRef(next) : null);
  });
}

/** `el`, or what's beside the place it had when it has gone from there. */
export function stillThere(el: HTMLElement | null | undefined): HTMLElement | undefined {
  while (el && beside.has(el)) el = beside.get(el)?.deref();
  return el?.isConnected ? el : undefined;
}
