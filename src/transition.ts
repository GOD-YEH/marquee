// Moving from one screen to another (docs/STANDARDS.md §2.6). The browser takes a picture of the old
// screen and of the new one and plays from the first to the second, with the header and tab bar left
// in place. Deeper is closer: opening something goes towards it, going back moves away again. What was
// opened from its artwork carries that along: it grows into the page's picture, and the page's picture
// (or the page itself, once that has been scrolled away) shrinks back into the card. The fades and the
// screens' own movement are in styles.css ("Between screens"), the artwork's is worked out here; a
// browser that can't do this fades the new screen in instead.
import { motionToken, reducedMotion } from './motion';
import { pictureOf } from './pictures';

/** Deeper into the app, back out of it, or across to another place (a tab); on the sign-in page, on to the next step or back. */
export type Step = 'in' | 'back' | 'tab' | 'card' | 'card-back';

const root = document.documentElement;
export const CAN_TRANSITION = typeof document.startViewTransition === 'function';
root.toggleAttribute('data-vt', CAN_TRANSITION);

const NAME = 'art';
/** Until the last line of a new page's words is there (styles.css, [data-lines]). */
const LINES_MS = 1000;
/** How much of a picture has to be in the window to be carried: a card's; and a page's, or the page goes back whole. */
const SOME = 0.3;
const MOST = 0.7;
let written = 0;
let running: ViewTransition | undefined;
const named = new Set<HTMLElement>();
const name = (el: HTMLElement, as = NAME, kind?: string) => {
  // The page itself has its name from styles.css: what's in it isn't to be left out of its picture.
  if (el === root) return;
  el.style.setProperty('view-transition-name', as);
  if (kind) el.style.setProperty('view-transition-class', kind);
  named.add(el);
};
const unname = () => {
  for (const el of named) for (const p of ['view-transition-name', 'view-transition-class']) el.style.removeProperty(p);
  named.clear();
};

type Box = { x: number; y: number; w: number; h: number };
/** Something that's carried, as it is on one screen. */
interface Shot {
  box: Box;
  corner: number;
  /** Which picture it shows, and where all of that is: the box shows a part of it. */
  picture?: string;
  whole?: (ratio: number) => Box;
  ratio?: number;
}

/** A page that goes back whole is a sheet from the start, with a sheet's corners. */
const PAGE_CORNER = 28;

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};

export function shotOf(el: HTMLElement): Shot {
  if (el === root) return { box: { x: 0, y: 0, w: innerWidth, h: innerHeight }, corner: PAGE_CORNER };
  const box = boxOf(el);
  const round = getComputedStyle(el).borderTopLeftRadius;
  const shot: Shot = { box, corner: round.endsWith('%') ? (parseFloat(round) / 100) * Math.min(box.w, box.h) : parseFloat(round) || 0 };
  // Of Home's picks the last is the one that's showing.
  const img = [...el.querySelectorAll<HTMLImageElement>('.img > img')].pop();
  if (!img) return shot;
  shot.picture = pictureOf(img.currentSrc || img.src);
  if (img.naturalWidth) shot.ratio = img.naturalWidth / img.naturalHeight;
  // Measured now: once the next screen is up, this one takes no room.
  const b = img.getBoundingClientRect();
  const [px, py] = getComputedStyle(img)
    .objectPosition.split(' ')
    .map((v) => parseFloat(v) / 100);
  // As object-fit: cover lays it out.
  shot.whole = (ratio) => {
    const w = Math.max(b.width, b.height * ratio);
    const h = w / ratio;
    return { x: b.left + (b.width - w) * px, y: b.top + (b.height - h) * py, w, h };
  };
  return shot;
}

/** Where a picture is in the frame that goes from one box to the other, and how much larger than it was taken. */
type Place = { x: number; y: number; k: number };
type Ways = { old: Place[]; new: Place[] };
type Spot = { x: number; y: number };
const AS_IT_IS: Place = { x: 0, y: 0, k: 1 };

/** The same picture on both screens: the two are kept exactly on top of each other all the way. */
function aligned(from: Shot, to: Shot): Ways | undefined {
  const ratio = from.picture && from.picture === to.picture ? (to.ratio ?? from.ratio) : undefined;
  if (!ratio) return undefined;
  const [a, b] = [from.whole!(ratio), to.whole!(ratio)];
  const k = b.w / a.w;
  const end: Place = { k, x: b.x + (from.box.x - a.x) * k - to.box.x, y: b.y + (from.box.y - a.y) * k - to.box.y };
  const start: Place = { k: 1 / k, x: a.x + (to.box.x - b.x) / k - from.box.x, y: a.y + (to.box.y - b.y) / k - from.box.y };
  return { old: [AS_IT_IS, end], new: [start, AS_IT_IS] };
}

/** Another picture: the small one stands in the middle of the frame, as high as that, before the large one, which fills it. */
function standing(from: Box, to: Box): Ways {
  const oldIsSmall = from.w * from.h < to.w * to.h;
  const [small, large] = oldIsSmall ? [from, to] : [to, from];
  const up = large.h / small.h;
  const far: Place = { k: up, x: (large.w - small.w * up) / 2, y: 0 };
  const down = Math.max(small.w / large.w, small.h / large.h);
  const back: Place = { k: down, x: (small.w - large.w * down) / 2, y: (small.h - large.h * down) / 2 };
  return oldIsSmall ? { old: [AS_IT_IS, far], new: [back, AS_IT_IS] } : { old: [AS_IT_IS, back], new: [far, AS_IT_IS] };
}

/** How far the artwork's way bends, as a part of its length, and at the most, in pixels. */
const BEND = 0.09;
const MOST_BEND = 44;
/**
 * What's carried goes on a slight arc, as a thing that's handed over does: up first and then across, and back
 * down the same way. This is how far it is beside the straight line, at each part of the way.
 */
function arc(from: Box, to: Box) {
  const [x, y] = [to.x + to.w / 2 - from.x - from.w / 2, to.y + to.h / 2 - from.y - from.h / 2];
  const far = Math.hypot(x, y);
  // Square to the way, on its upper side; the closer to straight up or down, the less there is of it.
  const bend = far < 1 ? 0 : (Math.min(far * BEND, MOST_BEND) / far) * (x < 0 ? -1 : 1) * Math.min(1, Math.abs(x / far) * 2);
  return (part: number) => {
    const k = 4 * part * (1 - part) * bend;
    return [k * y, -k * x];
  };
}

const between = (a: number, b: number, part: number) => a + (b - a) * part;
/** How far along it is, at even times from start to end (--ease-screen is a list of just that). */
function course(): number[] {
  const curve = motionToken('--ease-screen');
  return curve.startsWith('linear') ? (curve.match(/[\d.]+/g) ?? []).map(Number) : [0, 1];
}

/**
 * Carries what `from` and `to` show from where it was to where it is now, in the pictures the browser has of both.
 * The frame around them and what's in it have to keep together, also while the new page is busy, so this moves by
 * nothing but transforms: those go on by themselves, on a clock of their own, and a width or a height doesn't. So
 * the frame is the new one's, squeezed or stretched, and what's in it is stretched or squeezed by as much.
 */
function carry(as: string, from: Shot, to: Shot, ways: Ways, off: Spot, aside: (part: number) => number[] = () => [0, 0]) {
  const steps = course().map((part) => {
    const at = (k: keyof Box) => between(from.box[k], to.box[k], part);
    const [w, h] = [at('w') / to.box.w, at('h') / to.box.h];
    const [dx, dy] = aside(part);
    const inside = ([a, b]: Place[]) => {
      const k = between(a.k, b.k, part);
      return { transform: `matrix(${k / w}, 0, 0, ${k / h}, ${between(a.x, b.x, part) / w}, ${between(a.y, b.y, part) / h})` };
    };
    const corner = between(from.corner, to.corner, part);
    return {
      group: { transform: `matrix(${w}, 0, 0, ${h}, ${at('x') + dx + off.x}, ${at('y') + dy + off.y})` },
      'image-pair': { borderRadius: `${corner / w}px / ${corner / h}px` },
      old: inside(ways.old),
      new: inside(ways.new),
    };
  });
  for (const part of ['group', 'image-pair', 'old', 'new'] as const)
    animate(
      `${part}(${as})`,
      steps.map((s) => s[part]),
    );
}

/**
 * Where the browser has the window's top left corner while it plays: on a phone it counts from the top of the
 * screen, its own address bar included. The header tells: it's on every page, and doesn't move.
 */
function corner() {
  const nav = document.querySelector('.nav');
  if (!nav) return { x: 0, y: 0 };
  const r = nav.getBoundingClientRect();
  const at = new DOMMatrix(getComputedStyle(root, '::view-transition-group(nav)').transform);
  return { x: at.e - r.left, y: at.f - r.top };
}

const animate = (part: string, frames: Keyframe[], easing = 'linear') =>
  root.animate(frames, { duration: motionToken('--t-screen'), easing, fill: 'both', pseudoElement: `::view-transition-${part}` });

/** One of the things a pick says: where it is, how it's set (on which line, how long its lines are), and how far in a button's icon is. */
interface Said extends Shot {
  set?: number;
  icon?: number;
}

/**
 * What one of Home's picks and its page both say: its name, each of the facts, what it's about, Play. Those stay,
 * and go to where they are on the other. One that's set differently there than it was `before` (a fact on another
 * line, a text with other lines) goes and comes instead: on its way it would run through the rest, or through itself.
 */
function said(art: Element, before?: Map<string, Said>): Map<string, Said> {
  const found = new Map<string, Said>();
  const words = art.closest('main')?.querySelector('.hero-body.on, .detail-head');
  const add = (what: string, el?: HTMLElement | null, more?: Partial<Said>) => {
    if (!el) return;
    const as = `pick-${what}`;
    const other = before?.get(as);
    const again = !!other && other.set !== more?.set;
    name(el, again ? `${as}-there` : as, 'pick');
    if (!again) found.set(as, { ...shotOf(el), ...more });
  };
  add('name', words?.querySelector<HTMLElement>('.logo'));
  const about = words?.querySelector<HTMLElement>(':scope > p.words, .words > .clamp');
  if (about) add('about', about, { set: Math.round(boxOf(about).w) });
  const play = words?.querySelector<HTMLElement>('.btns > .primary');
  if (play) add('play', play, { icon: boxOf(play.firstElementChild!).x - boxOf(play).x });
  const facts = words?.querySelector('.facts');
  const top = facts && boxOf(facts);
  for (const f of facts?.querySelectorAll<HTMLElement>('[data-fact]') ?? []) {
    const { x, y, h } = boxOf(f);
    // The dot before one that starts a line hangs out of the line, where it isn't seen. In a picture of its own it would be.
    f.toggleAttribute('data-starts', x < top!.x - 1);
    add(`fact-${f.dataset.fact}`, f, { set: Math.round((y - top!.y) / h) });
  }
  return found;
}

/** Takes those along. Play is one button all the way, as wide as it has to be, with the two icons on each other. */
function carryWords(before: Map<string, Said>, after: Map<string, Said>, off: Spot) {
  for (const [as, to] of after) {
    const from = before.get(as);
    if (!from) continue;
    if (as === 'pick-play') {
      const [x, y] = [to.icon! - from.icon!, (to.box.h - from.box.h) / 2];
      carry(as, from, to, { old: [AS_IT_IS, { k: 1, x, y }], new: [{ k: 1, x: -x, y: -y }, AS_IT_IS] }, off);
    } else
      animate(
        `group(${as})`,
        [from, to].map(({ box }) => ({ transform: `translate(${box.x + off.x}px, ${box.y + off.y}px)` })),
        motionToken('--ease-screen'),
      );
  }
}

/** Whether this much of it is in the window. */
export function inView(el: Element | null | undefined, part = SOME): el is HTMLElement {
  if (!el?.isConnected) return false;
  if (el === root) return true;
  const r = el.getBoundingClientRect();
  const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
  const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
  return w > 0 && h > 0 && w * h > part * Math.min(r.width * r.height, innerWidth * innerHeight);
}

/** Home's picture settles slowly while it's up. Opened, it goes on doing that on its page, from where it was. */
function goOn(settling: Animation, at: CSSNumberish | null | undefined, picture: Element | null) {
  const effect = settling.effect as KeyframeEffect;
  const a = picture?.animate(effect.getKeyframes(), effect.getTiming());
  if (a) a.currentTime = at ?? null;
}

/** Home's picks, whose words are the title page's too. */
const isPick = (el?: Element | null) => !!el?.matches('.hero-pics');
const pictureIn = (el?: Element | null) => {
  const img = el && [...el.querySelectorAll<HTMLImageElement>('.img > img')].pop();
  return img ? pictureOf(img.currentSrc || img.src) : undefined;
};

/**
 * Shows the new screen by calling `update`, and plays the way there. `art` is the artwork that goes
 * from one screen to the other: where it is now, and where it is once the new screen is up. On the way
 * back that is what the page was opened from (`opener`), and the page goes there whole once its own
 * picture has been scrolled away.
 */
export function transition(step: Step, update: () => void, art?: { from?: Element | null; opener?: Element; to: () => Element | null | undefined }) {
  if (!CAN_TRANSITION || document.hidden) return update();
  unname();
  const opener = art?.opener;
  let from: HTMLElement | undefined;
  if (!reducedMotion()) {
    if (inView(art?.from, step === 'back' ? MOST : SOME)) from = art.from;
    else if (step === 'back' && opener?.isConnected) from = root;
  }
  const pick = !!from && (step === 'back' ? isPick(opener) && pictureIn(opener) === pictureIn(from) : isPick(from));
  clearTimeout(written);
  delete root.dataset.lines;
  delete root.dataset.over;
  root.toggleAttribute('data-pick', pick);
  root.dataset.nav = step;
  // While the old screen's picture is taken: "from", or "page" when that is what's carried. "to" for the new one's.
  if (from) root.dataset.art = from === root ? 'page' : 'from';
  else delete root.dataset.art;
  if (from) name(from);
  const before = from && shotOf(from);
  const saidBefore = pick ? said(from!) : undefined;
  const settling = pick && step === 'in' ? from!.querySelector('.hero-bg.on > .img')?.getAnimations()[0] : undefined;
  const settled = settling?.currentTime;
  let after: Shot | undefined;
  let saidAfter: Map<string, Said> | undefined;
  const t = document.startViewTransition(() => {
    unname();
    update();
    const to = from && art?.to();
    if (inView(to)) {
      root.dataset.art = 'to';
      name(to);
      if (settling) goOn(settling, settled, to.querySelector('.img'));
      else if (pick) for (const img of to.querySelectorAll('.img')) for (const a of img.getAnimations()) a.finish();
      after = shotOf(to);
      saidAfter = pick ? said(to, saidBefore) : undefined;
      // The smaller one is on top, and the other there whole from start to end, so what's behind never shows through.
      if (!pick) root.dataset.over = before!.box.w * before!.box.h < after.box.w * after.box.h ? 'old' : 'new';
      // The new page's words follow it, a line at a time. That goes on after the change itself is over.
      if (step === 'in') {
        root.dataset.lines = pick ? 'pick' : '';
        written = window.setTimeout(() => delete root.dataset.lines, LINES_MS);
      }
    } else {
      delete root.dataset.art;
      root.removeAttribute('data-pick');
    }
    // The screens go towards the card and away from it, wherever that is.
    const card = after && (step === 'back' ? after : before!).box;
    root.style.setProperty('--at', card ? `${card.x + card.w / 2}px ${card.y + card.h / 2}px` : '50% 50%');
  });
  running = t;
  t.ready.then(
    () => {
      if (!before || !after) return;
      const off = corner();
      carry(NAME, before, after, aligned(before, after) ?? standing(before.box, after.box), off, arc(before.box, after.box));
      if (saidBefore && saidAfter) carryWords(saidBefore, saidAfter, off);
    },
    () => undefined, // skipped: another one took over, or the window was hidden
  );
  const done = () => {
    if (running !== t) return;
    running = undefined;
    unname();
    root.removeAttribute('data-pick');
    root.style.removeProperty('--at');
    delete root.dataset.nav;
    delete root.dataset.art;
    delete root.dataset.over;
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
