import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { episodeLabel, progressPct } from '../api/jellyfin';
import { useApp, useShown, useTitle } from '../ctx';
import { ACTS_ON, downloadGroups, downloadLine, formatBytes, fraction, isActive, isComing, needsHelp, removedLine, sizeHere, sortDownloads } from '../../electron/downloadRules';
import { carryOn } from '../../electron/playerInfo';
import type { DownloadEntry } from '../../electron/types';
import { followShow, HERE, mediaUrl, savedItem, showDownloads, useDownload, useDownloads } from '../downloads';
import Either from '../components/Either';
import Empty from '../components/Empty';
import Img from '../components/Img';
import Menu from '../components/Menu';
import SelectBar, { Groups, PickMark, SelectButton, type BarAction } from '../components/SelectBar';
import { CheckIcon, CloseIcon, DownloadIcon, FolderIcon, InfoIcon, MoreIcon, PauseIcon, PlayIcon, RestartIcon, SelectIcon, TrashIcon } from '../components/Icons';
import { useExit, useRoom } from '../motion';
import { sayAfter, useRow, useSelection, type Selecting } from '../select';
import { notify } from '../toast';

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
 * connection. Those not here yet first, then by show and episode, or by name. The same page as
 * Android's.
 */
export default function Downloads() {
  const { place, changed } = useApp();
  const d = useDownloads((all) => all);
  const online = useOnline();
  const entries = sortDownloads(d.entries);
  const [menu, setMenu] = useState<MenuFor | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const open = useExit(menu, '--t-fast');
  const list = useRef<HTMLDivElement>(null);
  useRoom(list, entries.map((e) => e.itemId + partOf(e)).join());
  const [chosen, does] = useSelection(entries.map((e) => e.itemId));
  const select = useRef<HTMLButtonElement>(null);
  const choosing = !!chosen && entries.length > 0;
  useEffect(() => {
    if (chosen && !choosing) does.end(); // the last of them has gone
  }, [chosen, choosing, does]);
  useTitle('Downloads');
  // Each time it's shown: places go to the server and come from it, and missing subtitles are fetched.
  const shown = useShown();
  useEffect(() => {
    if (shown) void window.marquee.downloads?.sync().then((told) => told && changed());
  }, [shown, changed]);

  const done = entries.filter((e) => e.state === 'done').length;
  const used = sizeHere(entries);
  const sub = entries.length
    ? [!online && 'Offline', done > 0 && (done === 1 ? '1 title' : `${done} titles`), `${formatBytes(used)} on ${HERE}`, d.freeBytes > 0 && `${formatBytes(d.freeBytes)} free`]
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    <div className="page downloads">
      <div className="page-head">
        <div>
          <h1>Downloads</h1>
          {sub && <div className="page-count">{sub}</div>}
        </div>
        {entries.length > 0 && (
          <Either second={choosing} className="head-side">
            <div className="btns">
              <button className="btn glass sm" onClick={() => showDownloads()} title={d.folder}>
                <FolderIcon size={16} /> {SHOW_IN}
              </button>
              <SelectButton does={does} list={list} button={select} />
            </div>
            <Groups groups={downloadGroups(entries)} chosen={chosen} onPress={does.group} />
          </Either>
        )}
      </div>
      {entries.length === 0 && (
        <Empty
          icon={<DownloadIcon size={28} />}
          title="No downloads yet"
          text="Download movies and episodes from their pages to watch them without a connection."
          action={
            <button className="btn glass" onClick={() => place({ name: 'libraries' })}>
              Browse Libraries
            </button>
          }
        />
      )}
      <div className={`dl-list ${choosing ? 'choosing' : ''}`} ref={list}>
        {entries.map((e) => (
          <DownloadRow
            key={e.itemId}
            e={e}
            perSecond={e.state === 'downloading' ? d.perSecond : 0}
            openMenu={setMenu}
            chosen={choosing ? chosen.has(e.itemId) : undefined}
            does={does}
          />
        ))}
      </div>
      {open.shown && <DownloadMenu key={open.shown.id} {...open.shown} leaving={open.leaving} onClose={closeMenu} onSelect={does.begin} />}
      <SelectBar bar={choosing ? barFor(entries, chosen, does) : null} does={does} from={select} />
    </div>
  );
}

/** What can be done with the downloads chosen. */
function barFor(entries: DownloadEntry[], chosen: ReadonlySet<string>, does: Selecting) {
  const dl = window.marquee.downloads!;
  const picks = entries.filter((e) => chosen.has(e.itemId));
  const size = sizeHere(picks);
  const act = (name: BarAction['name'], run: (picks: DownloadEntry[]) => void, asks?: string): BarAction | false => {
    const on = (e: DownloadEntry) => ACTS_ON[name](e.state);
    return (
      entries.some(on) && {
        name,
        of: picks.filter(on).length,
        run: () => {
          run(picks.filter(on));
          does.end();
        },
        asks,
      }
    );
  };
  return {
    one: 'download',
    chosen: picks.length,
    line: size > 0 ? formatBytes(size) : '',
    actions: [
      act('Pause', (some) => void dl.pause(some.map((e) => e.itemId))),
      act('Resume', (some) => void dl.resume(some.map((e) => e.itemId))),
      act(
        'Remove',
        (some) => {
          void dl.remove(some.map((e) => e.itemId));
          sayAfter(removedLine(some, HERE));
        },
        size > 0 ? `Frees ${formatBytes(size)}` : '',
      ),
    ].filter((a) => a !== false),
  };
}

interface MenuFor {
  id: string;
  x: number;
  y: number;
  /** The button that opened it. */
  under?: DOMRect;
}

/** Which part of the list it's in: those still coming are above the ones that are here. */
const partOf = (e: DownloadEntry) => (e.state === 'done' ? 'here' : 'coming');

/** "Harbor Lights" and "S1 · E2 · Signal Fire" for an episode; a movie's name and year. */
function names(e: DownloadEntry) {
  const it = e.item || {};
  const title: string = it.Type === 'Episode' ? it.SeriesName || it.Name : it.Name;
  const sub: string = it.Type === 'Episode' ? [episodeLabel(it), it.Name].filter(Boolean).join(' · ') : it.ProductionYear ? String(it.ProductionYear) : '';
  return { title, sub };
}

/** Drawn again only when its own download changes, or whether it's chosen (undefined until some are being chosen). */
const DownloadRow = memo(function DownloadRow({
  e,
  perSecond,
  openMenu,
  chosen,
  does,
}: {
  e: DownloadEntry;
  perSecond: number;
  openMenu: (at: MenuFor) => void;
  chosen?: boolean;
  does: Selecting;
}) {
  const { play } = useApp();
  const { title, sub } = names(e);
  const watched = progressPct(savedItem(e));
  const done = e.state === 'done';
  const line = downloadLine(e, perSecond);
  const f = fraction(e);
  const menu = (el: HTMLElement, at?: { x: number; y: number }) => {
    const r = el.getBoundingClientRect();
    openMenu({ id: e.itemId, x: at?.x ?? r.right - 220, y: at?.y ?? r.bottom + 4 });
  };
  const row = useRow<HTMLDivElement>({
    id: e.itemId,
    chosen,
    can: true,
    does,
    menu,
    // A finished download plays; one still coming (or stopped) opens its actions.
    open: (el, at) => (done ? play(savedItem(e)) : menu(el, at)),
  });
  return (
    <div className="dl-row" data-part={partOf(e)} aria-label={[title, sub, line].filter(Boolean).join(', ')} {...row}>
      <div className="dl-art">
        {/* Without artwork the picture stays blank: the title is right beside it. */}
        <Img art={e.art ? { src: mediaUrl(e, e.art) } : undefined} alt="" fallback="" wide />
        {done && watched > 0 && (
          <div className="progress">
            <div style={{ width: `${watched}%` }} />
          </div>
        )}
        {done && e.played && (
          <span className="badge seen">
            <CheckIcon size={13} />
          </span>
        )}
        {done && (
          <span className="dl-art-icon">
            <PlayIcon size={18} />
          </span>
        )}
        <PickMark />
      </div>
      <div className="dl-info">
        <div className="dl-title">{title}</div>
        {sub && <div className="dl-sub">{sub}</div>}
        <div className={`dl-line ${needsHelp(e) ? 'warn' : ''}`}>{line}</div>
        {isComing(e) && (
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
          const r = ev.currentTarget.getBoundingClientRect();
          openMenu({ id: e.itemId, x: r.right - 220, y: r.bottom + 6, under: r });
        }}
      >
        <MoreIcon />
      </button>
    </div>
  );
});

/** Actions for one download, in the actions menu (§4). */
function DownloadMenu({ id, x, y, under, leaving, onClose, onSelect }: MenuFor & { leaving: boolean; onClose: () => void; onSelect: (id: string) => void }) {
  const { play, go } = useApp();
  // What can be done changes as it comes down, but not while the menu leaves.
  const now = useDownload(id);
  const shown = useRef(now);
  if (now && !leaving) shown.current = now;
  useEffect(() => {
    if (!now) onClose();
  }, [now, onClose]);
  const e = shown.current;
  if (!e) return null;
  const dl = window.marquee.downloads!;
  const it = savedItem(e);
  const resume = !!carryOn(it);
  const run = (fn: () => unknown) => () => {
    if (leaving) return;
    onClose();
    fn();
  };
  return (
    <Menu x={x} y={y} under={under} label={[e.item?.SeriesName, episodeLabel(it), it.Name].filter(Boolean).join(' · ')} leaving={leaving} onClose={onClose}>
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
      {(e.state === 'failed' || e.state === 'retrying') && (
        <button role="menuitem" onClick={run(() => dl.resume([id]))}>
          <RestartIcon size={16} /> {e.state === 'failed' ? 'Try Again' : 'Try Now'}
        </button>
      )}
      {e.state === 'paused' && (
        <button role="menuitem" onClick={run(() => dl.resume([id]))}>
          <DownloadIcon size={16} /> Resume Download
        </button>
      )}
      {isActive(e) && (
        <button role="menuitem" onClick={run(() => dl.pause([id]))}>
          <PauseIcon size={16} /> Pause Download
        </button>
      )}
      <button role="menuitem" onClick={run(() => go({ name: 'detail', id }))}>
        <InfoIcon size={16} /> Open
      </button>
      <button role="menuitem" onClick={run(() => showDownloads(id))}>
        <FolderIcon size={16} /> {SHOW_IN}
      </button>
      <div className="menu-sep" role="separator" />
      <button role="menuitem" onClick={run(() => onSelect(id))}>
        <SelectIcon size={16} /> Select
      </button>
      {e.auto && (
        <button role="menuitem" onClick={run(() => followShow(e.item.SeriesId, false))}>
          <CloseIcon size={16} /> Stop Downloading Next Episodes
        </button>
      )}
      <button
        role="menuitem"
        className="danger"
        onClick={run(() => {
          void dl.remove([id]);
          notify(removedLine([e], HERE));
        })}
      >
        <TrashIcon size={16} /> {e.state === 'done' || e.state === 'failed' ? 'Remove Download' : 'Cancel Download'}
      </button>
    </Menu>
  );
}
