import { useState, type ReactNode } from 'react';
import type { Item } from '../api/jellyfin';
import { useMarks } from '../marks';
import { BookmarkIcon, CheckIcon, HeartIcon } from './Icons';

/** A round button that's on or off, and answers at once. Its icon acts it out when it's switched here, not when the page opens with it on. */
export function Mark({ on, label, look = '', onToggle, children }: { on: boolean; label: string; look?: string; onToggle: () => void; children: ReactNode }) {
  const [used, setUsed] = useState(false);
  return (
    <button
      className={`btn glass round ${look} ${on ? 'on' : ''} ${used ? (on ? 'now-on' : 'now-off') : ''}`}
      onAnimationEnd={() => setUsed(false)}
      onClick={() => {
        setUsed(true);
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
  const of = item.Type === 'Season' ? 'Season ' : '';
  return (
    <Mark on={played} look="seen" label={`Mark ${of}as ${played ? 'Unwatched' : 'Watched'}`} onToggle={() => void togglePlayed()}>
      <CheckIcon size={18} />
    </Mark>
  );
}

/** On the watchlist: a bookmark, on films and shows. */
export function WatchlistButton({ item }: { item: Item }) {
  const { saved, toggleSaved } = useMarks(item);
  return (
    <Mark on={saved} look="saved" label={saved ? 'Remove from Watchlist' : 'Add to Watchlist'} onToggle={() => void toggleSaved()}>
      <BookmarkIcon size={19} filled={saved} />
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
