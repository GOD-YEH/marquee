import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { Item } from '../api/jellyfin';
import { useArrive } from '../ctx';
import { reducedMotion } from '../motion';
import Card, { type CardLines, type CardVariant } from './Card';
import { ChevronLeft, ChevronRight } from './Icons';

/** On which sides something that scrolls sideways has more. `count` is how many are in it. */
export function useMore(ref: RefObject<HTMLElement | null>, count: number) {
  const [more, setMore] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 4;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      // Runs on every scroll frame: redraw only when a side actually changes.
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    el.addEventListener('scroll', update, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', update);
    };
  }, [ref, count]);
  return more;
}

/** Something that scrolls sideways. With a mouse, an arrow shows on a side that has more. */
export function Scroller({ className, count, start = 0, children }: { className: string; count: number; start?: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const more = useMore(ref, count);
  // It opens at the one it's about, when that isn't the first.
  useLayoutEffect(() => {
    const row = ref.current;
    const [first, at] = [row?.children[0], row?.children[start]] as HTMLElement[];
    if (row && at && start > 0) row.scrollLeft = at.offsetLeft - first.offsetLeft;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scroll = (dir: number) => {
    const el = ref.current;
    el?.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: reducedMotion() ? 'auto' : 'smooth' });
  };
  // The keyboard goes along the row itself (src/arrows.ts), so the arrows are for the pointer only.
  const arrow = (side: 'left' | 'right', dir: number, icon: ReactNode) => (
    <button className={`row-arrow glassy ${side} ${more[side] ? 'on' : ''}`} onClick={() => scroll(dir)} tabIndex={-1} aria-hidden="true">
      {icon}
    </button>
  );
  return (
    <div className="row-wrap">
      <div className={`row-scroll ${className}`} ref={ref}>
        {children}
      </div>
      {arrow('left', -1, <ChevronLeft size={24} />)}
      {arrow('right', 1, <ChevronRight size={24} />)}
    </div>
  );
}

/** The heading over a row. One that leads somewhere is the button that goes there. */
export function RowHead({ title, onOpen }: { title: string; onOpen?: () => void }) {
  return (
    <div className="row-head">
      <h2>
        {onOpen ? (
          <button className="row-link" onClick={onOpen}>
            {title} <ChevronRight size={20} />
          </button>
        ) : (
          title
        )}
      </h2>
    </div>
  );
}

/** A heading over a row of titles; nothing when there are none. */
export default function Row({
  title,
  items,
  variant = 'poster',
  playOnClick,
  onOpen,
  now,
  lines,
}: {
  title: string;
  items: Item[];
  variant?: CardVariant;
  playOnClick?: boolean;
  /** Where its heading leads: the library it's from. */
  onOpen?: () => void;
  /** The one whose page this is (its Id): lit, and the row starts there. */
  now?: string;
  /** What's written under each, in place of the usual. */
  lines?: (it: Item) => CardLines;
}) {
  const arrive = useArrive();
  if (!items.length) return null;
  return (
    <section className={`row ${arrive}`}>
      <RowHead title={title} onOpen={onOpen} />
      <Scroller className={variant} count={items.length} start={now ? items.findIndex((it) => it.Id === now) : 0}>
        {items.map((it) => (
          <Card key={it.Id} item={it} variant={variant} playOnClick={playOnClick} now={it.Id === now} lines={lines} />
        ))}
      </Scroller>
    </section>
  );
}
