import { episodeLabel, progressPct, remaining, type Item } from '../api/jellyfin';
import { useApp } from '../ctx';
import Img from './Img';
import { CheckIcon, PlayIcon } from './Icons';

export type CardVariant = 'poster' | 'landscape';

/** Lets a clickable non-button element (a card, a list row) open with Enter or Space, like a button. */
export function onActivateKey(fn: () => void) {
  return (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fn();
    }
  };
}

/** Where clicking an item should take you. */
export function useOpen() {
  const { go } = useApp();
  return (it: Item) => {
    if (it.Type === 'CollectionFolder' || it.Type === 'Folder' || it.Type === 'UserView')
      go({ name: 'library', id: it.Id, title: it.Name, collectionType: it.CollectionType });
    else if (it.Type === 'BoxSet') go({ name: 'library', id: it.Id, title: it.Name, collectionType: 'boxset-items' });
    else if (it.Type === 'Person') go({ name: 'person', id: it.Id, title: it.Name });
    else if (it.Type === 'Season' && it.SeriesId) go({ name: 'detail', id: it.SeriesId, seasonId: it.Id });
    else go({ name: 'detail', id: it.Id });
  };
}

export default function Card({ item, variant = 'poster', playOnClick = false }: { item: Item; variant?: CardVariant; playOnClick?: boolean }) {
  const { jf, play, openMenu } = useApp();
  const open = useOpen();
  const pct = progressPct(item);
  const canPlay = ['Movie', 'Episode', 'Series', 'Season', 'Video', 'MusicVideo'].includes(item.Type);
  const played = item.UserData?.Played;
  const unplayed = item.UserData?.UnplayedItemCount;
  const img = variant === 'landscape' ? jf.landscape(item, 560) : jf.poster(item, 360);

  const activate = () => (playOnClick ? play(item) : open(item));
  const title = item.Type === 'Episode' && variant === 'landscape' ? item.SeriesName || item.Name : item.Name;
  const sub =
    item.Type === 'Episode'
      ? `${episodeLabel(item)}${variant === 'landscape' ? ` · ${item.Name}` : ''}`
      : pct > 0 && variant === 'landscape'
        ? remaining(item)
        : item.ProductionYear
          ? String(item.ProductionYear)
          : '';

  return (
    <div
      className={`card ${variant}`}
      role="button"
      tabIndex={0}
      aria-label={[title, sub].filter(Boolean).join(', ')}
      onClick={activate}
      onKeyDown={(e) => {
        // The Menu key or Shift+F10 opens the actions menu, as a right-click does.
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          openMenu(item, r.left + 16, r.top + 16);
          return;
        }
        onActivateKey(activate)(e);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu(item, e.clientX, e.clientY);
      }}
      aria-haspopup="menu"
      title={item.Name}
    >
      <div className="card-art">
        <Img src={img} alt={item.Name} />
        {played && (
          <span className="badge-check">
            <CheckIcon size={14} />
          </span>
        )}
        {!played && !!unplayed && <span className="badge-count">{unplayed}</span>}
        {pct > 0 && pct < 100 && (
          <div className="progress">
            <div style={{ width: `${pct}%` }} />
          </div>
        )}
        <div className="card-hover">
          {canPlay && <button
            className="card-play"
            onClick={(e) => {
              e.stopPropagation();
              play(item);
            }}
            title="Play"
            aria-label={`Play ${item.Name}`}
            tabIndex={-1}
          >
            <PlayIcon size={22} />
          </button>}
        </div>
      </div>
      <div className="card-meta">
        <div className="card-title">{title}</div>
        {sub && <div className="card-sub">{sub}</div>}
      </div>
    </div>
  );
}
