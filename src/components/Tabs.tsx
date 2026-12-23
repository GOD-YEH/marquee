import { useEffect, useRef, type ReactNode } from 'react';
import { Glide, reducedMotion } from '../motion';
import { useMore } from './Row';

/**
 * Choices side by side in a glass capsule (STANDARDS §4): the places in the header, the seasons of a
 * show. The chosen one has the class "on" and a lighter pill under it that glides there. When they
 * don't all fit the row scrolls, with the chosen one kept in sight. `on` is the choice, `count` how
 * many there are.
 */
export default function Tabs({ on, count, label, className = '', children }: { on: unknown; count: number; label: string; className?: string; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const more = useMore(row, count);
  const placed = useRef(false);
  useEffect(() => {
    const el = row.current;
    const lit = el?.querySelector<HTMLElement>(':scope > .on');
    if (el && lit) el.scrollTo({ left: lit.offsetLeft - (el.clientWidth - lit.offsetWidth) / 2, behavior: placed.current && !reducedMotion() ? 'smooth' : 'auto' });
    placed.current = true;
  }, [on, count]);
  return (
    <nav className={`tabs glassy ${className}`} aria-label={label}>
      <div className={`tabs-row ${more.left ? 'more-left' : ''} ${more.right ? 'more-right' : ''}`} ref={row}>
        <Glide on={on} className="pill" />
        {children}
      </div>
    </nav>
  );
}
