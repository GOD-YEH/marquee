import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Item } from '../api/jellyfin';
import Card, { type CardVariant } from './Card';
import { ChevronLeft, ChevronRight } from './Icons';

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
  const ref = useRef<HTMLDivElement>(null);
  // Arrows only appear on a side that actually has more to scroll to.
  const [edges, setEdges] = useState({ left: false, right: false });
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    // Runs on every scroll frame: re-render the row only when an arrow actually appears or goes.
    setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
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
  }, [update, items.length]);

  if (!items.length) return null;
  const scroll = (dir: number) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
  };
  return (
    <section className="row">
      <div className="row-head">
        <h2>{title}</h2>
        {action}
      </div>
      <div className="row-wrap">
        {edges.left && (
          <button className="row-arrow left" onClick={() => scroll(-1)} aria-label="Scroll left">
            <ChevronLeft size={28} />
          </button>
        )}
        <div className={`row-scroll ${variant}`} ref={ref}>
          {items.map((it) => (
            <Card key={it.Id} item={it} variant={variant} playOnClick={playOnClick} />
          ))}
        </div>
        {edges.right && (
          <button className="row-arrow right" onClick={() => scroll(1)} aria-label="Scroll right">
            <ChevronRight size={28} />
          </button>
        )}
      </div>
    </section>
  );
}
