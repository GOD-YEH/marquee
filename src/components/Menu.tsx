import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useBackCloses } from '../back';
import { stillThere, topScreen } from '../beside';
import { useScrollBar } from '../scrollbars';

/** Room between a menu and the window's edge, and between it and the button it's under. */
const EDGE = 8;
const GAP = 6;
/** Letters typed this soon after one another are one word. */
const WORD_MS = 700;

/**
 * A menu (STANDARDS §4), growing from a point in the window, or from the button it's `under`, and kept
 * inside the window; on a phone, a sheet at the bottom. The first item has the focus, or the one that's
 * ticked. The arrow keys move, and so do letters, to what starts with them. Esc, Tab, Back, a click
 * elsewhere, scrolling, resizing or leaving the window closes it. It takes --t-fast to leave: keep it in
 * the page that long, with useExit.
 */
export default function Menu({
  x,
  y,
  under,
  label,
  leaving,
  onClose,
  children,
}: {
  x: number;
  y: number;
  /** The button it belongs to: at least as wide, and over it when there's more room there. */
  under?: DOMRect;
  /** What it's for: the title's name. */
  label: string;
  leaving: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Where the focus was when the menu opened, to put it back.
  const opener = useRef(document.activeElement as HTMLElement | null);
  const [pos, setPos] = useState<CSSProperties>({ left: x, top: y });
  const typed = useRef({ word: '', at: 0 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const [w, h] = [el.offsetWidth, el.offsetHeight];
    let [left, top] = [x, y];
    let from = [x, y];
    if (under) {
      if (left + w > innerWidth - EDGE) left = under.right - w;
      const over = top + h > innerHeight - EDGE && under.top > innerHeight - under.bottom;
      if (over) top = under.top - GAP - h;
      from = [under.left + under.width / 2, over ? under.top : under.bottom];
    }
    left = Math.max(EDGE, Math.min(left, innerWidth - w - EDGE));
    top = Math.max(EDGE, Math.min(top, innerHeight - h - EDGE));
    setPos({ left, top, transformOrigin: `${from[0] - left}px ${from[1] - top}px` });
    const ticked = el.querySelector<HTMLButtonElement>('[aria-checked="true"]');
    (ticked ?? el.querySelector('button'))?.focus({ preventScroll: true });
    if (ticked) list.current!.scrollTop = ticked.offsetTop - (list.current!.clientHeight - ticked.offsetHeight) / 2;
  }, [x, y, under]);
  useScrollBar(list);

  useBackCloses(!leaving, onClose);
  useEffect(() => {
    if (leaving) {
      if (ref.current?.contains(document.activeElement)) (stillThere(opener.current) ?? topScreen())?.focus?.({ preventScroll: true });
      return;
    }
    const close = () => onClose();
    // The page stands still under it: a scroll still running stops here, and a new one closes it.
    const y = window.scrollY;
    window.scrollTo({ top: y, behavior: 'instant' });
    const onScroll = () => Math.abs(window.scrollY - y) > 2 && close();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    window.addEventListener('popstate', close);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('popstate', close);
    };
  }, [leaving, onClose]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    // The menu has the keyboard: nothing under it acts on these keys as well.
    e.stopPropagation();
    const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button') || []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const n = items.length;
    if (e.key === 'Escape' || e.key === 'Tab') onClose();
    else if (e.key === 'ArrowDown') items[(i + 1) % n]?.focus();
    else if (e.key === 'ArrowUp') items[(i - 1 + n) % n]?.focus();
    else if (e.key === 'Home') items[0]?.focus();
    else if (e.key === 'End') items[n - 1]?.focus();
    else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = performance.now();
      const word = (now - typed.current.at < WORD_MS ? typed.current.word : '') + e.key.toLowerCase();
      typed.current = { word, at: now };
      // The same letter again goes to the next one with it.
      const again = word.length > 1 && [...word].every((c) => c === word[0]);
      const from = again || word.length === 1 ? i + 1 : i;
      const start = again ? word[0] : word;
      const next = [...items.slice(from), ...items.slice(0, from)].find((b) => b.textContent!.trim().toLowerCase().startsWith(start));
      next?.focus();
    } else return;
    e.preventDefault();
  };

  const state = leaving ? 'leaving' : '';
  return (
    <>
      {/* A press elsewhere closes the menu, and does nothing else. */}
      <div
        className={`menu-behind ${state}`}
        onPointerDown={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        className={`menu glassy thick ${state}`}
        role="menu"
        aria-label={label}
        ref={ref}
        style={{ ...pos, minWidth: under && Math.max(180, under.width) }}
        onKeyDown={onKeyDown}
        // The second click of a double click on what opened it isn't meant for what came up there.
        onClickCapture={(e) => e.detail > 1 && e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="menu-title" aria-hidden="true">
          {label}
        </div>
        <div className="menu-list" ref={list}>
          {children}
        </div>
      </div>
    </>
  );
}
