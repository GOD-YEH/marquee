import { useState } from 'react';
import { removedLine } from '../../electron/downloadRules';
import { carryOn } from '../../electron/playerInfo';
import { itemLabel, type Item } from '../api/jellyfin';
import { useApp, type MenuFrom } from '../ctx';
import { HAS_DOWNLOADS, HERE, useDownload } from '../downloads';
import { canSave, useMarks } from '../marks';
import { onWay } from '../play';
import { useCurrent } from '../titles';
import { notify } from '../toast';
import { isPlayable, useOpen } from './Card';
import { BookmarkIcon, CheckIcon, CloseIcon, DownloadIcon, HeartIcon, InfoIcon, PlayIcon, RestartIcon, SelectIcon, ShowIcon, TrashIcon } from './Icons';
import Menu from './Menu';

export type MenuAt = MenuFrom & { item: Item; x: number; y: number };

/** Right-click (or the Menu key, or a long press) on a title: the common actions without opening it. */
export default function ItemMenu({ at, leaving, onClose }: { at: MenuAt; leaving: boolean; onClose: () => void }) {
  const { play, ready, go } = useApp();
  const open = useOpen();
  const marks = useMarks(at.item);
  // As things stood when it opened: what the chosen item changes shouldn't rewrite the menu as it leaves.
  const [it] = useState(useCurrent(at.item));
  const [{ played, favorite, saved: later }] = useState(marks);
  const [saved] = useState(useDownload(it.Id));
  // Single videos the server lets this account download (the main process checks the file too).
  const canDownload = HAS_DOWNLOADS && ['Movie', 'Episode', 'Video', 'MusicVideo'].includes(it.Type) && it.CanDownload !== false;
  const playable = isPlayable(it);
  const resume = !!carryOn(it);

  const run = (fn: () => unknown) => () => {
    if (leaving) return;
    onClose();
    fn();
  };

  return (
    <Menu x={at.x} y={at.y} under={at.under} label={itemLabel(it)} leaving={leaving} onClose={onClose}>
      {playable && (
        <button role="menuitem" onClick={run(() => play(it))} {...onWay(() => ready(it))}>
          <PlayIcon size={16} /> {resume ? 'Resume' : 'Play'}
        </button>
      )}
      {playable && resume && (
        <button role="menuitem" onClick={run(() => play(it, { fromStart: true }))}>
          <RestartIcon size={16} /> Play from Start
        </button>
      )}
      <button role="menuitem" onClick={run(() => open(it))}>
        <InfoIcon size={16} /> Open
      </button>
      {it.Type === 'Episode' && it.SeriesId && (
        <button role="menuitem" onClick={run(() => go({ name: 'detail', id: it.SeriesId!, seasonId: it.SeasonId }))}>
          <ShowIcon size={16} /> Go to Show
        </button>
      )}
      {it.Type !== 'Folder' && <div className="menu-sep" role="separator" />}
      {(playable || it.Type === 'BoxSet') && (
        <button role="menuitem" onClick={run(marks.togglePlayed)}>
          <CheckIcon size={16} /> {played ? 'Mark as Unwatched' : 'Mark as Watched'}
        </button>
      )}
      {canSave(it) && (
        <button role="menuitem" onClick={run(marks.toggleSaved)}>
          <BookmarkIcon size={16} filled={later} /> {later ? 'Remove from Watchlist' : 'Add to Watchlist'}
        </button>
      )}
      {it.Type !== 'Folder' && (
        <button role="menuitem" onClick={run(marks.toggleFavorite)}>
          <HeartIcon size={16} filled={favorite} /> {favorite ? 'Remove from Favorites' : 'Add to Favorites'}
        </button>
      )}
      {at.remove && (
        <button role="menuitem" onClick={run(at.remove)}>
          <CloseIcon size={16} /> Remove from Continue Watching
        </button>
      )}
      {(saved || canDownload) && <div className="menu-sep" role="separator" />}
      {(saved || canDownload) && at.select && (
        <button role="menuitem" onClick={run(at.select)}>
          <SelectIcon size={16} /> Select
        </button>
      )}
      {canDownload && !saved && (
        <button
          role="menuitem"
          onClick={run(async () => {
            const why = await window.marquee.downloads!.start(it.Id);
            notify(why ?? `Downloading ${it.Name}`, why ? 'error' : 'info');
          })}
        >
          <DownloadIcon size={16} /> Download
        </button>
      )}
      {saved && (
        <button
          role="menuitem"
          className="danger"
          onClick={run(() => {
            void window.marquee.downloads!.remove([it.Id]);
            notify(removedLine([saved], HERE));
          })}
        >
          <TrashIcon size={16} /> {saved.state === 'done' || saved.state === 'failed' ? 'Remove Download' : 'Cancel Download'}
        </button>
      )}
    </Menu>
  );
}
