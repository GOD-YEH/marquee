// The player's icons are the app's own (src/components/Icons.tsx), so a gear is the same gear everywhere.
import type { ReactNode } from 'react';

/** Two icons in one place, one turning into the other: `b` while `on`, else `a`. */
export function Swap({ on, a, b }: { on: boolean; a: ReactNode; b: ReactNode }) {
  return (
    <span className={`swap ${on ? 'on' : ''}`} aria-hidden="true">
      <span>{a}</span>
      <span>{b}</span>
    </span>
  );
}
