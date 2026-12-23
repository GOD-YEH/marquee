import type { ReactNode } from 'react';
import { StarIcon } from './Icons';
import type { Item } from '../api/jellyfin';

/**
 * A line of facts with dots between, such as what's known about a title: "8.2 · 2024 · 1h 52m · Drama,
 * Mystery". Each by its name, so it can be told which one is where on another screen (src/transition.ts).
 * Empty ones are left out, and a line that wraps never starts or ends with a dot.
 */
export default function Facts({ of, className = 'facts' }: { of: Record<string, ReactNode | false | undefined>; className?: string }) {
  const facts = Object.entries(of).filter(([, f]) => f != null && f !== false && f !== '');
  if (!facts.length) return null;
  return (
    <div className={`dotted ${className}`}>
      <div>
        {facts.map(([what, f]) => (
          <span key={what} data-fact={what}>
            {f}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Its score, with a star. */
export const stars = (it: Item) =>
  it.CommunityRating ? (
    <span className="rating" aria-label={`Rated ${it.CommunityRating.toFixed(1)} out of 10`}>
      <StarIcon /> {it.CommunityRating.toFixed(1)}
    </span>
  ) : undefined;

export const seasonsLabel = (it: Item) => (it.Type === 'Series' && it.ChildCount ? (it.ChildCount === 1 ? '1 season' : `${it.ChildCount} seasons`) : undefined);

/** Quiet marks after the facts: what it's rated, and the picture and sound it comes in. */
export function Marks({ of, waits = false }: { of: string[]; waits?: boolean }) {
  if (!of.length && !waits) return null;
  return (
    <div className="marks">
      {of.map((m) => (
        <span key={m} className="mark">
          {m}
        </span>
      ))}
      {waits && [32, 40, 48].map((w) => <span key={w} className="mark skel" style={{ width: w }} />)}
    </div>
  );
}
