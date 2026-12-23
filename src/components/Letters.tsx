import { useEffect, useRef, useState } from 'react';
import { useShown } from '../ctx';

export const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
/** How long the pointer rests on a letter, while dragging along them, before the list goes there. */
const REST_MS = 90;

/** The letter a title is under. Those that don't start with one (a digit, another script) have none. */
export const letterOf = (name = '') => {
  const c = name.trim().charAt(0).normalize('NFD').charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : /\d/.test(c) ? '#' : '';
};

/**
 * The alphabet down the side of a list sorted by title. Click a letter, or drag along them, to go there;
 * from the keyboard, type it.
 */
export default function Letters({ current, onPick }: { current: string; onPick: (letter: string) => void }) {
  const shown = useShown();
  const [held, setHeld] = useState<string>();
  const rest = useRef(0);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA)$/.test(el.tagName)) return;
      if (document.documentElement.classList.contains('player-open')) return;
      const c = e.key.length === 1 ? letterOf(e.key) : '';
      if (c) pick.current(c);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown]);

  const at = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return LETTERS[Math.max(0, Math.min(LETTERS.length - 1, Math.floor(((e.clientY - r.top) / r.height) * LETTERS.length)))];
  };
  const hold = (letter: string, wait: number) => {
    if (letter === held) return;
    setHeld(letter);
    window.clearTimeout(rest.current);
    rest.current = window.setTimeout(() => pick.current(letter), wait);
  };
  const lit = held ?? current;
  return (
    <div
      className={`letters ${held ? 'held' : ''}`}
      aria-hidden="true"
      onPointerDown={(e) => {
        if (e.button) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        hold(at(e), 0);
      }}
      onPointerMove={(e) => held && hold(at(e), REST_MS)}
      onPointerUp={() => setHeld(undefined)}
      onPointerCancel={() => setHeld(undefined)}
    >
      {LETTERS.map((l) => (
        <span key={l} className={l === lit ? 'on' : ''}>
          {l}
        </span>
      ))}
      {held && (
        <b className="letters-now glassy thick" style={{ top: `${((LETTERS.indexOf(held) + 0.5) / LETTERS.length) * 100}%` }}>
          {held}
        </b>
      )}
    </div>
  );
}
