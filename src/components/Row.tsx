import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Item } from '../api/jellyfin';
import { useArrive } from '../ctx';
import { reducedMotion } from '../motion';
import Card, { type CardVariant } from './Card';
import { ChevronLeft, ChevronRight } from './Icons';

/** Something that scrolls sideways. With a mouse, an arrow shows on a side that has more. */
export function Scroller({ className, count, children }: { className: string; count: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    // Runs on every scroll frame: redraw only when an arrow actually comes or goes.
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    el.addEventListener('scroll', update, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', update);
    };
  }, [update, count]);

  const scroll = (dir: number) => {
    const el = ref.current;
    el?.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: reducedMotion() ? 'auto' : 'smooth' });
  };
  // The keyboard goes along the row itself (src/arrows.ts), so the arrows are for the pointer only.
  const arrow = (side: 'left' | 'right', dir: number, icon: ReactNode) => (
    <button className={`row-arrow ${side} ${more[side] ? 'on' : ''}`} onClick={() => scroll(dir)} tabIndex={-1} aria-hidden="true">
      {icon}
    </button>
  );
  return (
    <div className="row-wrap">
      <div className={`row-scroll ${className}`} ref={ref}>
        {children}
      </div>
      {arrow('left', -1, <ChevronLeft size={28} />)}
      {arrow('right', 1, <ChevronRight size={28} />)}
    </div>
  );
}

/** A heading over a row of titles; nothing when there are none. */
export default function Row({
  title,
  items,
  variant = 'poster',
  playOnClick,
  action,
}: {
  title: string;
  items: Item[];
  variant?: CardVariant;
  playOnClick?: boolean;
  action?: ReactNode;
}) {
  const arrive = useArrive();
  if (!items.length) return null;
  return (
    <section className={`row ${arrive}`}>
      <div className="row-head">
        <h2>{title}</h2>
        {action}
      </div>
      <Scroller className={variant} count={items.length}>
        {items.map((it) => (
          <Card key={it.Id} item={it} variant={variant} playOnClick={playOnClick} />
        ))}
      </Scroller>
    </section>
  );
}
