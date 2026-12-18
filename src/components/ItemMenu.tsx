import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TICKS_PER_SECOND, itemLabel, type Item } from '../api/jellyfin';
import { useApp } from '../ctx';
import { useOpen } from './Card';
import { CheckIcon, HeartIcon, PlayIcon, RestartIcon } from './Icons';

export type MenuAt = { item: Item; x: number; y: number };

/** Right-click (or the Menu key) on a card: the common actions without opening the title. */
export default function ItemMenu({ at, onClose, onChanged }: { at: MenuAt; onClose: () => void; onChanged: () => void }) {
  const { jf, play, go, notify } = useApp();
  const open = useOpen();
  const ref = useRef<HTMLDivElement>(null);
  // Where focus was when the menu opened (the card), so Esc can put it back.
  const opener = useRef(document.activeElement as HTMLElement | null);
  const [pos, setPos] = useState({ left: at.x, top: at.y });
  const it = at.item;
  const playable = ['Movie', 'Episode', 'Series', 'Season', 'Video', 'MusicVideo'].includes(it.Type);
  const canMark = playable || it.Type === 'BoxSet';
  const hasResume = (it.UserData?.PlaybackPositionTicks || 0) > 30 * TICKS_PER_SECOND;
  const played = !!it.UserData?.Played;
  const fav = !!it.UserData?.IsFavorite;

  // Keep the menu inside the window, and put focus on its first item.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ left: Math.min(at.x, window.innerWidth - r.width - 8), top: Math.min(at.y, window.innerHeight - r.height - 8) });
    el.querySelector<HTMLButtonElement>('button')?.focus();
  }, [at]);

  useEffect(() => {
    const close = () => onClose();
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    window.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', close, { passive: true });
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  }, [onClose]);

  const run = (fn: () => unknown) => () => {
    onClose();
    fn();
  };
  const update = async (what: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      onChanged();
    } catch (e: any) {
      notify(`Couldn't update ${what}: ${e?.message || e}`, 'error');
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button') || []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      opener.current?.focus?.();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = items.length;
      items[(i + (e.key === 'ArrowDown' ? 1 : n - 1) + n) % n]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      items[e.key === 'Home' ? 0 : items.length - 1]?.focus();
    }
  };

  return (
    <div className="menu" role="menu" aria-label={itemLabel(it)} ref={ref} style={pos} onKeyDown={onKeyDown} onContextMenu={(e) => e.preventDefault()}>
      {playable && (
        <button role="menuitem" onClick={run(() => play(it))}>
          <PlayIcon size={16} /> {hasResume ? 'Resume' : 'Play'}
        </button>
      )}
      {playable && hasResume && (
        <button role="menuitem" onClick={run(() => play(it, { fromStart: true }))}>
          <RestartIcon size={16} /> Play from Start
        </button>
      )}
      <button role="menuitem" onClick={run(() => open(it))}>
        <span className="menu-icon" /> Open
      </button>
      {it.Type === 'Episode' && it.SeriesId && (
        <button role="menuitem" onClick={run(() => go({ name: 'detail', id: it.SeriesId!, seasonId: it.SeasonId }))}>
          <span className="menu-icon" /> Go to Show
        </button>
      )}
      <div className="menu-sep" role="separator" />
      {canMark && (
        <button role="menuitem" onClick={run(() => update('watched status', () => jf.setPlayed(it.Id, !played)))}>
          <CheckIcon size={16} /> {played ? 'Mark as Unwatched' : 'Mark as Watched'}
        </button>
      )}
      <button role="menuitem" onClick={run(() => update('Favorites', () => jf.setFavorite(it.Id, !fav)))}>
        <HeartIcon size={16} filled={fav} /> {fav ? 'Remove from Favorites' : 'Add to Favorites'}
      </button>
    </div>
  );
}
