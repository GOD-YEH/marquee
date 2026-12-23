import { useState, type ReactNode } from 'react';
import type { Item } from '../api/jellyfin';
import { useMarks } from '../marks';
import { CheckIcon, HeartIcon } from './Icons';

/** A round button that's on or off, and answers at once. Its icon pops when it's switched on here, not when the page opens with it on. */
function Mark({ on, label, look = '', onToggle, children }: { on: boolean; label: string; look?: string; onToggle: () => void; children: ReactNode }) {
  const [popped, setPopped] = useState(false);
  return (
    <button
      className={`btn glass round ${on ? `on ${look}` : ''} ${popped && on ? 'pop' : ''}`}
      onAnimationEnd={() => setPopped(false)}
      onClick={() => {
        setPopped(true);
        onToggle();
      }}
      title={label}
      aria-label={label}
      aria-pressed={on}
    >
      {children}
    </button>
  );
}

/** Watched, as everywhere: a tick. */
export function WatchedButton({ item }: { item: Item }) {
  const { played, togglePlayed } = useMarks(item);
  return (
    <Mark on={played} label={played ? 'Mark as Unwatched' : 'Mark as Watched'} onToggle={() => void togglePlayed()}>
      <CheckIcon size={18} />
    </Mark>
  );
}

/** Favorite, as everywhere: a heart, on titles and on people. */
export function FavoriteButton({ item }: { item: Item }) {
  const { favorite, toggleFavorite } = useMarks(item);
  return (
    <Mark on={favorite} look="fav" label={favorite ? 'Remove from Favorites' : 'Add to Favorites'} onToggle={() => void toggleFavorite()}>
      <HeartIcon size={20} filled={favorite} />
    </Mark>
  );
}
