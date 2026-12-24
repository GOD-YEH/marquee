// Scroll bars (STANDARDS §4). With a mouse or a trackpad, what scrolls has one of ours, which floats over it, so
// nothing ever moves aside for it. The system's own can't be relied on for that: some float, some take a strip of the
// window, and on a Mac that changes while the app runs, as soon as a mouse is connected. Phones and tablets keep
// theirs (styles.css, "Scroll bars").
import { useEffect, type RefObject } from 'react';
import { reducedMotion } from './motion';

/** How long it stays after the last movement, and the least it's tall. */
const STAY_MS = 900;
const LEAST = 48;
/** A pointer that moves less than this while it's down is a press, not a drag. */
const STILL = 3;

const root = document.documentElement;

/** Draws the scroll bar of `list` in `host`, whose right edge it's at, and keeps it in step. Returns how to take it away again. */
export function scrollBar(list: HTMLElement, host: HTMLElement): () => void {
  const bar = document.createElement('div');
  bar.className = list === root ? 'scroll-bar page-bar' : 'scroll-bar';
  bar.setAttribute('aria-hidden', 'true');
  const thumb = bar.appendChild(document.createElement('i'));
  host.appendChild(bar);

  // How long what scrolls is and how much of it shows, then how long the bar and its thumb are. On a phone the bar isn't there.
  let [all, view, track, size] = [0, 0, 0, 0];
  let timer = 0;
  const hide = () => bar.classList.remove('on');
  const place = () => {
    if (track) thumb.style.transform = `translateY(${all > view ? (list.scrollTop / (all - view)) * (track - size) : 0}px)`;
  };
  const measure = () => {
    [all, view] = [list.scrollHeight, list.clientHeight];
    // Out of sight, but still there: the browser drops a page change when something that takes part in it goes.
    bar.classList.toggle('none', all <= view + 1);
    track = bar.clientHeight;
    size = Math.min(track, Math.max(LEAST, (track * view) / all));
    thumb.style.height = `${size}px`;
    place();
  };
  const onScroll = () => {
    place();
    // Going to another screen isn't scrolling, though that one may start further down.
    if (root.dataset.nav) return hide();
    if (!track) return;
    bar.classList.add('on');
    window.clearTimeout(timer);
    timer = window.setTimeout(hide, STAY_MS);
  };

  // Drag the thumb; a press beside it glides there.
  let grip: number | undefined;
  let pressed: number | undefined;
  const goTo = (e: PointerEvent, behavior: ScrollBehavior) =>
    list.scrollTo({ top: ((e.clientY - bar.getBoundingClientRect().top - grip!) / Math.max(1, track - size)) * (all - view), behavior });
  bar.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const at = thumb.getBoundingClientRect();
    const beside = e.clientY < at.top || e.clientY > at.bottom;
    grip = beside ? size / 2 : e.clientY - at.top;
    pressed = e.clientY;
    bar.setPointerCapture(e.pointerId);
    bar.classList.add('held');
    if (beside) goTo(e, reducedMotion() ? 'instant' : 'smooth');
  });
  bar.addEventListener('pointermove', (e) => {
    if (grip === undefined || (pressed !== undefined && Math.abs(e.clientY - pressed) < STILL)) return;
    pressed = undefined;
    goTo(e, 'instant');
  });
  const release = () => {
    if (grip === undefined) return;
    grip = undefined;
    bar.classList.remove('held');
    onScroll();
  };
  bar.addEventListener('pointerup', release);
  bar.addEventListener('pointercancel', release);
  // What had the keyboard keeps it.
  bar.addEventListener('mousedown', (e) => e.preventDefault());

  const what = list === root ? window : list;
  const watch = new ResizeObserver(measure);
  watch.observe(list);
  what.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', measure);
  measure();
  return () => {
    watch.disconnect();
    window.clearTimeout(timer);
    what.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', measure);
    bar.remove();
  };
}

/** The same for a list that scrolls by itself, once `there`. What it's in has a position and doesn't scroll. */
export function useScrollBar(list: RefObject<HTMLElement | null>, there = true) {
  useEffect(() => (there && list.current ? scrollBar(list.current, list.current.parentElement!) : undefined), [list, there]);
}
