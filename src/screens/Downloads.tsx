import { useCallback, useEffect, useState } from 'react';
import { episodeLabel, TICKS_PER_SECOND } from '../api/jellyfin';
import { useApp } from '../ctx';
import { downloadLine, formatBytes, fraction, isActive, sortDownloads } from '../../electron/downloadRules';
import type { DownloadEntry } from '../../electron/types';
import { mediaUrl, savedItem, useDownloads } from '../downloads';
import Empty from '../components/Empty';
import Img from '../components/Img';
import Menu from '../components/Menu';
import { onActivateKey } from '../components/Card';
import { CheckIcon, ChevronRight, DownloadIcon, FolderIcon, MoreIcon, PlayIcon, RestartIcon, TrashIcon } from '../components/Icons';

/** "Show in Finder" on a Mac, "Show in Explorer" on Windows. */
export const SHOW_IN = document.documentElement.classList.contains('platform-mac') ? 'Show in Finder' : 'Show in Explorer';

/** Whether the computer has a network connection (not whether the server answers). */
export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/**
 * Downloads (STANDARDS §11, desktop): every title saved on this computer, playable without a
 * connection. Still downloading (or stopped) first, then by show and episode, or by name. The same
 * page as Android's.
 */
export default function Downloads() {
  const { tab } = useApp();
  const d = useDownloads();
  const online = useOnline();
  const entries = sortDownloads(d.entries);
  const [menu, setMenu] = useState<{ itemId: string; x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  // The server may answer now: send it where things were left offline, fetch missing subtitles.
  useEffect(() => {
    void window.marquee.downloads?.sync();
  }, []);

  const done = entries.filter((e) => e.state === 'done');
  const used = entries.reduce((n, e) => n + (e.state === 'done' ? e.total : e.bytes), 0);
  const sub = entries.length
    ? [!online && 'Offline', done.length === 1 ? '1 title' : `${done.length} titles`, `${formatBytes(used)} on this computer`, `${formatBytes(d.freeBytes)} free`]
        .filter(Boolean)
        .join(' · ')
    : '';
  const menuEntry = menu && entries.find((e) => e.itemId === menu.itemId);

  return (
    <div className="page downloads">
      <div className="page-head">
        <div>
          <h1>Downloads</h1>
          {sub && <div className="muted">{sub}</div>}
        </div>
        {entries.length > 0 && (
          <button className="btn glass sm" onClick={() => window.marquee.downloads?.show()} title={d.folder}>
            <FolderIcon size={16} /> {SHOW_IN}
          </button>
        )}
      </div>
      {entries.length === 0 && (
        <Empty
          icon={<DownloadIcon size={28} />}
          title="No downloads yet"
          text="Download movies and episodes from their pages to watch them without a connection."
          action={
            <button className="btn primary" onClick={() => tab({ name: 'libraries' })}>
              Browse Libraries
            </button>
          }
        />
      )}
      <div className="dl-list">
        {entries.map((e) => (
          <DownloadRow key={e.itemId} e={e} onMenu={(x, y) => setMenu({ itemId: e.itemId, x, y })} />
        ))}
      </div>
      {menu && menuEntry && <DownloadMenu e={menuEntry} x={menu.x} y={menu.y} onClose={closeMenu} />}
    </div>
  );
}

/** "Harbor Lights" and "S1 · E2 · Signal Fire" for an episode; a movie's name and year. */
function names(e: DownloadEntry) {
  const it = e.item || {};
  const title: string = it.Type === 'Episode' ? it.SeriesName || it.Name : it.Name;
  const sub: string = it.Type === 'Episode' ? [episodeLabel(it), it.Name].filter(Boolean).join(' · ') : it.ProductionYear ? String(it.ProductionYear) : '';
  return { title, sub };
}

function DownloadRow({ e, onMenu }: { e: DownloadEntry; onMenu: (x: number, y: number) => void }) {
  const { play } = useApp();
  const { title, sub } = names(e);
  const runtime = Number(e.item?.RunTimeTicks) || 0;
  const watched = e.played ? 100 : runtime > 0 ? Math.min(100, (e.positionTicks / runtime) * 100) : 0;
  const done = e.state === 'done';
  const line = downloadLine(e);
  const f = fraction(e);
  // A finished download plays; one still coming (or stopped) opens its actions.
  const activate = (x: number, y: number) => (done ? play(savedItem(e)) : onMenu(x, y));
  const fromButton = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    onMenu(r.right - 220, r.bottom + 4);
  };
  return (
    <div
      className="dl-row"
      role="button"
      tabIndex={0}
      aria-label={[title, sub, line].filter(Boolean).join(', ')}
      onClick={(ev) => activate(ev.clientX, ev.clientY)}
      onKeyDown={(ev) => {
        if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10')) {
          ev.preventDefault();
          fromButton(ev.currentTarget);
        } else onActivateKey(() => activate(0, 0))(ev);
      }}
      onContextMenu={(ev) => {
        ev.preventDefault();
        onMenu(ev.clientX, ev.clientY);
      }}
    >
      <div className="dl-art">
        {/* Without artwork the picture stays blank: the title is right beside it. */}
        <Img src={e.art ? mediaUrl(e, e.art) : undefined} alt={title} fallback="" />
        {done && watched > 0 && !e.played && (
          <div className="progress">
            <div style={{ width: `${watched}%` }} />
          </div>
        )}
        {done && <span className="dl-art-icon">{e.played ? <CheckIcon size={16} /> : <PlayIcon size={18} />}</span>}
      </div>
      <div className="dl-info">
        <div className="dl-title">{title}</div>
        {sub && <div className="dl-sub">{sub}</div>}
        <div className={`dl-line ${e.state === 'failed' ? 'warn' : ''}`}>{line}</div>
        {isActive(e) && (
          <div className="dl-bar" role="progressbar" aria-label={line} aria-valuemin={0} aria-valuemax={100} aria-valuenow={f != null ? Math.floor(f * 100) : undefined}>
            <div style={{ width: `${(f ?? 0) * 100}%` }} />
          </div>
        )}
      </div>
      <button
        className="icon-btn"
        title="More"
        aria-label={`More for ${title}`}
        onClick={(ev) => {
          ev.stopPropagation();
          fromButton(ev.currentTarget);
        }}
        onKeyDown={(ev) => ev.stopPropagation()}
      >
        <MoreIcon />
      </button>
    </div>
  );
}

/** Actions for one download, in the actions menu (§4). */
function DownloadMenu({ e, x, y, onClose }: { e: DownloadEntry; x: number; y: number; onClose: () => void }) {
  const { play, go, notify } = useApp();
  const it = savedItem(e);
  const resume = !e.played && e.positionTicks > 30 * TICKS_PER_SECOND;
  const run = (fn: () => unknown) => () => {
    onClose();
    fn();
  };
  return (
    <Menu x={x} y={y} label={[e.item?.SeriesName, episodeLabel(it), it.Name].filter(Boolean).join(' · ')} onClose={onClose}>
      {e.state === 'done' && (
        <button role="menuitem" onClick={run(() => play(it))}>
          <PlayIcon size={16} /> {resume ? 'Resume' : 'Play'}
        </button>
      )}
      {e.state === 'done' && resume && (
        <button role="menuitem" onClick={run(() => play(it, { fromStart: true }))}>
          <RestartIcon size={16} /> Play from Start
        </button>
      )}
      {e.state === 'failed' && (
        <button
          role="menuitem"
          onClick={run(async () => {
            const why = await window.marquee.downloads!.start(e.itemId, e.sourceId);
            if (why) notify(why, 'error');
          })}
        >
          <DownloadIcon size={16} /> Try Again
        </button>
      )}
      <button role="menuitem" onClick={run(() => go({ name: 'detail', id: e.itemId }))}>
        <ChevronRight size={16} /> Open
      </button>
      <button role="menuitem" onClick={run(() => window.marquee.downloads!.show(e.itemId))}>
        <FolderIcon size={16} /> {SHOW_IN}
      </button>
      <div className="menu-sep" role="separator" />
      <button
        role="menuitem"
        className="danger"
        onClick={run(() => {
          void window.marquee.downloads!.remove(e.itemId);
          notify(e.state === 'done' ? `Removed ${it.Name} from this computer` : e.state === 'failed' ? `Removed ${it.Name}` : `Cancelled ${it.Name}`);
        })}
      >
        <TrashIcon size={16} /> {e.state === 'done' || e.state === 'failed' ? 'Remove Download' : 'Cancel Download'}
      </button>
    </Menu>
  );
}
