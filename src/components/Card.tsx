import { memo, useRef } from 'react';
import { cardLines, itemLabel, progressPct, type Item } from '../api/jellyfin';
import { useApp, type MenuFrom } from '../ctx';
import { onWay } from '../play';
import { isMenuKey, useMenuPress } from '../press';
import { useCurrent } from '../titles';
import Img from './Img';
import { CheckIcon, MoreIcon, PlayIcon } from './Icons';

export type CardVariant = 'poster' | 'landscape';

/** Kinds of titles that play when asked to; a show or season plays its next episode. */
const PLAYABLE = new Set(['Movie', 'Episode', 'Series', 'Season', 'Video', 'MusicVideo']);
export const isPlayable = (it: Item) => PLAYABLE.has(it.Type);

/** Pictures are asked for at the size they're drawn, for this screen's sharpness. */
const SHARP = Math.min(3, Math.max(1.5, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1));
export const imageWidth = (css: number) => Math.round(css * SHARP);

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

/** Where clicking an item should take you. `from` is its artwork, which grows into the title page's. */
export function useOpen() {
  const { go } = useApp();
  return (it: Item, from?: Element | null) => {
    if (it.Type === 'CollectionFolder' || it.Type === 'UserView') go({ name: 'library', id: it.Id, title: it.Name, collectionType: it.CollectionType });
    else if (it.Type === 'Folder') go({ name: 'library', id: it.Id, title: it.Name, inside: true });
    else if (it.Type === 'BoxSet') go({ name: 'library', id: it.Id, title: it.Name, collectionType: 'boxset-items', inside: true });
    else if (it.Type === 'Person') go({ name: 'person', id: it.Id, title: it.Name }, from);
    else if (it.Type === 'Season' && it.SeriesId) go({ name: 'detail', id: it.SeriesId, seasonId: it.Id }, from);
    else go({ name: 'detail', id: it.Id }, from);
  };
}

/**
 * What sits on a title's artwork: the watched tick or how many are left, and how far along it is. Under
 * the pointer, Play and the title's actions.
 */
export function ArtMarks({ item, onPlay, from }: { item: Item; onPlay?: () => void; from?: MenuFrom }) {
  const { openMenu, ready } = useApp();
  const pct = progressPct(item);
  const played = item.UserData?.Played;
  const left = item.UserData?.UnplayedItemCount;
  // Watched while it's being looked at: then the tick springs up, rather than being there.
  const before = useRef({ id: item.Id, played });
  if (before.current.id !== item.Id) before.current = { id: item.Id, played };
  return (
    <>
      {played ? (
        <span className={`badge seen ${before.current.played ? '' : 'now-on'}`}>
          <CheckIcon size={13} />
        </span>
      ) : (
        !!left && <span className="badge">{left}</span>
      )}
      {pct > 0 && (
        <div className="progress">
          <div style={{ width: `${pct}%` }} />
        </div>
      )}
      <div className="card-hover">
        {onPlay ? (
          <button
            className="card-play"
            onClick={(e) => {
              e.stopPropagation();
              onPlay();
            }}
            {...onWay(() => ready(item))}
            title="Play"
            aria-label={`Play ${itemLabel(item)}`}
            tabIndex={-1}
          >
            <PlayIcon size={18} />
          </button>
        ) : (
          <span />
        )}
        <button
          className="card-more"
          onClick={(e) => {
            e.stopPropagation();
            const under = e.currentTarget.getBoundingClientRect();
            openMenu(item, under.left, under.bottom + 6, { ...from, under });
          }}
          title="More"
          aria-label={`More for ${itemLabel(item)}`}
          tabIndex={-1}
        >
          <MoreIcon size={18} />
        </button>
      </div>
    </>
  );
}

export type CardLines = { title: string; sub: string };

/** A title as a poster or a wide picture, with its name and one line under it. */
export default memo(function Card({
  item,
  variant = 'poster',
  playOnClick = false,
  now = false,
  lines,
  onRemove,
}: {
  item: Item;
  variant?: CardVariant;
  playOnClick?: boolean;
  /** The page it's on is this title's. */
  now?: boolean;
  lines?: (it: Item) => CardLines;
  /** Its menu has a way to take it out of the row. */
  onRemove?: (it: Item) => void;
}) {
  const { jf, play, ready, openMenu } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const open = useOpen();
  const it = useCurrent(item);
  const wide = variant === 'landscape';
  const { title, sub } = lines?.(it) ?? cardLines(it, wide);
  const label = itemLabel(it);
  const activate = (el: HTMLElement) => (playOnClick ? play(it) : open(it, el.querySelector('.card-art')));
  const from: MenuFrom | undefined = onRemove && {
    remove: () => {
      // The keyboard goes on with the one that takes its place.
      const el = ref.current;
      const next = el?.nextElementSibling ?? el?.previousElementSibling ?? el?.closest('main');
      (next as HTMLElement | undefined)?.focus({ preventScroll: true });
      onRemove(item);
    },
  };
  const press = useMenuPress((x, y) => openMenu(it, x, y, from));
  const way = playOnClick ? onWay(() => ready(it)) : onWay(() => jf.ahead(it), false);

  return (
    <div
      ref={ref}
      className={`card ${variant} ${now ? 'now' : ''}`}
      role="button"
      tabIndex={0}
      aria-current={now || undefined}
      aria-label={[title, sub].filter(Boolean).join(', ')}
      aria-haspopup="menu"
      title={label}
      onClick={(e) => activate(e.currentTarget)}
      onKeyDown={(e) => {
        const el = e.currentTarget;
        if (isMenuKey(e)) {
          e.preventDefault();
          const r = el.getBoundingClientRect();
          openMenu(it, r.left + 16, r.top + 16, from);
        } else onActivateKey(() => activate(el))(e);
      }}
      {...way}
      {...press}
      onPointerDown={(e) => {
        way.onPointerDown(e);
        press.onPointerDown(e);
      }}
    >
      <div className="card-art">
        <Img art={wide ? jf.landscape(it, imageWidth(340)) : jf.poster(it, imageWidth(230))} alt={label} wide={wide} />
        <ArtMarks item={it} onPlay={isPlayable(it) ? () => play(it) : undefined} from={from} />
      </div>
      <div className="card-meta">
        <div className="card-title">{title}</div>
        <div className="card-sub">{sub}</div>
      </div>
    </div>
  );
});
