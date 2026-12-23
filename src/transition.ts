// Moving from one screen to another (docs/STANDARDS.md §2.6). The browser takes a picture of the old
// screen and of the new one and plays from the first to the second, with the header and tab bar left
// in place. Opening a title from its artwork carries the artwork along: it grows into the title
// page's picture, and shrinks back into the card on the way back. The animations are in styles.css
// ("Between screens"); a browser that can't do this fades the new screen in instead.
import { motionToken, reducedMotion } from './motion';

/** Deeper into the app, back out of it, or across to another place (a tab); on the sign-in page, on to the next step or back. */
export type Step = 'in' | 'back' | 'tab' | 'card' | 'card-back';

const root = document.documentElement;
export const CAN_TRANSITION = typeof document.startViewTransition === 'function';
root.toggleAttribute('data-vt', CAN_TRANSITION);

const NAME = 'art';
let running: ViewTransition | undefined;
const named = new Set<HTMLElement>();
const name = (el: HTMLElement) => {
  el.style.setProperty('view-transition-name', NAME);
  named.add(el);
};
const unname = () => {
  for (const el of named) el.style.removeProperty('view-transition-name');
  named.clear();
};

/** Whether enough of it is in the window for the eye to follow. */
function inView(el: Element | null | undefined): el is HTMLElement {
  if (!el?.isConnected) return false;
  const r = el.getBoundingClientRect();
  const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
  const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
  return w > 0 && h > 0 && w * h > 0.3 * Math.min(r.width * r.height, innerWidth * innerHeight);
}

/**
 * Shows the new screen by calling `update`, and plays the way there. `art` is the artwork that goes
 * from one screen to the other: where it is now, and where it is once the new screen is up.
 */
export function transition(step: Step, update: () => void, art?: { from?: Element | null; to: () => Element | null | undefined }) {
  if (!CAN_TRANSITION || document.hidden) return update();
  unname();
  const still = reducedMotion();
  const from = !still && inView(art?.from) ? art.from : undefined;
  const corner = from ? getComputedStyle(from).borderRadius : '';
  root.dataset.nav = step;
  // "from" while the old screen's picture is taken, "to" for the new one's.
  if (from) root.dataset.art = 'from';
  else delete root.dataset.art;
  if (from) name(from);
  let cornerTo: string | undefined;
  const t = document.startViewTransition(() => {
    unname();
    update();
    const to = from && art?.to();
    if (inView(to)) {
      cornerTo = getComputedStyle(to).borderRadius;
      root.dataset.art = 'to';
      name(to);
    } else delete root.dataset.art;
  });
  running = t;
  t.ready.then(
    () => {
      if (cornerTo === undefined) return;
      // The frame around both pictures goes from the corners of the one to those of the other.
      root.animate(
        { borderRadius: [corner, cornerTo] },
        { duration: motionToken('--t-slow'), easing: motionToken('--ease-move'), pseudoElement: `::view-transition-image-pair(${NAME})` },
      );
    },
    () => undefined, // skipped: another one took over, or the window was hidden
  );
  const done = () => {
    if (running !== t) return;
    running = undefined;
    unname();
    delete root.dataset.nav;
    delete root.dataset.art;
  };
  t.finished.then(done, done);
  t.updateCallbackDone.catch((e) => console.error(e));
}

// While a change is being played the browser shows pictures of the two screens, and a press would land on
// nothing. So a press ends the change and goes to what is really there. The second half of a double-click
// doesn't: it was meant for the screen that has just gone.
let last: { x: number; y: number; at: number } | undefined;
let ended = false;
addEventListener(
  'pointerdown',
  (e) => {
    const twice = last && e.timeStamp - last.at < 500 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 24;
    last = { x: e.clientX, y: e.clientY, at: e.timeStamp };
    ended = !!running && !twice;
    if (ended) running?.skipTransition();
  },
  true,
);
addEventListener(
  'click',
  (e) => {
    // With a mouse the press itself was still on nothing, so the click is too.
    const there = ended && e.target === root ? document.elementFromPoint(e.clientX, e.clientY) : null;
    ended = false;
    if (!there || there === root) return;
    e.stopImmediatePropagation();
    there.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, detail: 1, clientX: e.clientX, clientY: e.clientY }));
  },
  true,
);
