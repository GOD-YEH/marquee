import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useBackCloses } from '../back';

/** How long a menu takes to leave (styles.css, .menu.leaving): keep it in the page that long, with useExit. */
export const MENU_LEAVE_MS = 160;

/**
 * An actions menu at a point in the window (STANDARDS §4), growing from there and kept inside the
 * window; on a phone, a sheet at the bottom. The first item has the focus, the arrow keys move, and Esc,
 * Tab, Back, a click elsewhere, scrolling, resizing or leaving the window closes it.
 */
export default function Menu({
  x,
  y,
  label,
  leaving,
  onClose,
  children,
}: {
  x: number;
  y: number;
  /** What it's for: the title's name. */
  label: string;
  leaving: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Where the focus was when the menu opened, to put it back.
  const opener = useRef(document.activeElement as HTMLElement | null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - el.offsetHeight - 8)),
    });
    el.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, [x, y]);

  useBackCloses(!leaving, onClose);
  useEffect(() => {
    if (leaving) {
      if (ref.current?.contains(document.activeElement)) opener.current?.focus?.({ preventScroll: true });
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
    else return;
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
        className={`menu ${state}`}
        role="menu"
        aria-label={label}
        ref={ref}
        style={{ ...pos, transformOrigin: `${x - pos.left}px ${y - pos.top}px` }}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="menu-title" aria-hidden="true">
          {label}
        </div>
        {children}
      </div>
    </>
  );
}
