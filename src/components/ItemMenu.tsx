import { TICKS_PER_SECOND, itemLabel, type Item } from '../api/jellyfin';
import { useApp } from '../ctx';
import { findDownload, HAS_DOWNLOADS, useDownloads } from '../downloads';
import { useOpen } from './Card';
import { CheckIcon, DownloadIcon, HeartIcon, PlayIcon, RestartIcon, TrashIcon } from './Icons';
import Menu from './Menu';

export type MenuAt = { item: Item; x: number; y: number };

/** Right-click (or the Menu key) on a card: the common actions without opening the title. */
export default function ItemMenu({ at, onClose, onChanged }: { at: MenuAt; onClose: () => void; onChanged: () => void }) {
  const { jf, play, go, notify } = useApp();
  const open = useOpen();
  const it = at.item;
  const downloads = useDownloads();
  const saved = findDownload(downloads, it.Id);
  // Single videos the server lets this account download (the main process checks the file too).
  const canDownload = HAS_DOWNLOADS && ['Movie', 'Episode', 'Video', 'MusicVideo'].includes(it.Type) && it.CanDownload !== false;
  const playable = ['Movie', 'Episode', 'Series', 'Season', 'Video', 'MusicVideo'].includes(it.Type);
  const canMark = playable || it.Type === 'BoxSet';
  const hasResume = (it.UserData?.PlaybackPositionTicks || 0) > 30 * TICKS_PER_SECOND;
  const played = !!it.UserData?.Played;
  const fav = !!it.UserData?.IsFavorite;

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

  return (
    <Menu x={at.x} y={at.y} label={itemLabel(it)} onClose={onClose}>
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
      {(saved || canDownload) && <div className="menu-sep" role="separator" />}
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
            void window.marquee.downloads!.remove(it.Id);
            notify(saved.state === 'done' ? `Removed ${it.Name} from this computer` : `Cancelled ${it.Name}`);
          })}
        >
          <TrashIcon size={16} /> {saved.state === 'done' || saved.state === 'failed' ? 'Remove Download' : 'Cancel Download'}
        </button>
      )}
    </Menu>
  );
}
