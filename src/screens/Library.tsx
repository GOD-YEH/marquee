import { useCallback, useEffect, useRef, useState } from 'react';
import { countLabel, number, type Item } from '../api/jellyfin';
import { useApp, useAsync, useRefreshWhenShown, useTitle } from '../ctx';
import ErrorBox from '../components/ErrorBox';
import { SkeletonGrid } from '../components/Skeleton';
import Empty from '../components/Empty';
import Grid, { type GridHandle } from '../components/Grid';
import Letters, { letterOf } from '../components/Letters';
import Picker from '../components/Picker';
import { LibrariesIcon, ShuffleIcon, SortIcon } from '../components/Icons';
import { useSwap } from '../motion';

/** Titles come this many at a time, the ones in view first. */
const PAGE = 60;
/** Random order is new with every request, so it can't be asked for in pages: it's one list of this many. */
const RANDOM = 300;
/** A list goes past quickly when it's dragged along: only where it stops is asked for. */
const SETTLE_MS = 80;
/** Shorter lists don't need an alphabet to get around in. */
const LETTERS_FROM = 80;

const SORTS: { label: string; sortBy: string; shows?: string; order: 'Ascending' | 'Descending' }[] = [
  { label: 'Title', sortBy: 'SortName', order: 'Ascending' },
  // A show with a new episode is new again, as on Home.
  { label: 'Recently Added', sortBy: 'DateCreated,SortName', shows: 'DateLastContentAdded,SortName', order: 'Descending' },
  { label: 'Release Date', sortBy: 'PremiereDate,ProductionYear,SortName', order: 'Descending' },
  { label: 'Rating', sortBy: 'CommunityRating,SortName', order: 'Descending' },
  { label: 'Random', sortBy: 'Random', order: 'Ascending' },
];

const RECENT = SORTS.findIndex((s) => s.label === 'Recently Added');

function typesFor(collectionType?: string) {
  switch (collectionType) {
    case 'movies':
      return { includeItemTypes: 'Movie', recursive: true };
    case 'tvshows':
      return { includeItemTypes: 'Series', recursive: true };
    case 'boxsets':
      return { includeItemTypes: 'BoxSet', recursive: true };
    default:
      return { recursive: false };
  }
}

type Prefs = { sort: number; unwatched: boolean };
const prefsKey = (id: string) => `marquee.library.${id}`;
function loadPrefs(id: string): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(prefsKey(id)) || '{}');
    return { sort: Number.isInteger(p.sort) && SORTS[p.sort] ? p.sort : 0, unwatched: p.unwatched === true };
  } catch {
    return { sort: 0, unwatched: false };
  }
}
function savePrefs(id: string, p: Prefs) {
  try {
    localStorage.setItem(prefsKey(id), JSON.stringify(p));
  } catch {
    // Storage full or blocked: the choice just isn't remembered.
  }
}

/** A list as far as it's here: how long it is, and the titles in the places that have come. */
type List = { params: string; total: number; of: number; items: (Item | undefined)[] };

/** The library's titles for these filters, page by page as they come into view. The last list stays until the new one is here. */
function useList(params: Record<string, string | number | boolean | undefined>, random: boolean, again: number) {
  const { jf } = useApp();
  const refreshKey = useRefreshWhenShown();
  const [list, setList] = useState<List>();
  const [failed, setFailed] = useState('');
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify(params) + again;
  /** The pages asked for in this list. A refresh asks for those in view again, and the rest as they come by. */
  const asked = useRef({ key: '', pages: new Set<number>() });
  const view = useRef({ from: 0, to: 1 });
  const timer = useRef(0);

  const load = useCallback(() => {
    const mine = asked.current;
    const get = (p: number) => {
      mine.pages.add(p);
      jf.items({ ...params, startIndex: p * PAGE, limit: random ? RANDOM : PAGE }).then(
        (r) => {
          if (asked.current !== mine) return;
          setFailed('');
          setList((l) => {
            const items = l?.params === key ? l.items.slice(0, r.TotalRecordCount) : [];
            r.Items.forEach((it, i) => (items[p * PAGE + i] = it));
            return { params: key, items, of: r.TotalRecordCount, total: random ? r.Items.length : r.TotalRecordCount };
          });
        },
        (e) => {
          if (asked.current !== mine) return;
          mine.pages.delete(p);
          setFailed(e?.message || String(e));
        },
      );
    };
    if (random) return void (mine.pages.size || get(0));
    const last = Math.floor((view.current.to - 1) / PAGE);
    for (let p = Math.floor(view.current.from / PAGE); p <= last; p++) if (!mine.pages.has(p)) get(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jf, key, random]);

  useEffect(() => {
    // Other filters start from the top; a refresh or Try Again stays where it is.
    if (asked.current.key !== key) view.current = { from: 0, to: 1 };
    // A new random order after every video would lose your place in it.
    else if (random && asked.current.pages.size) return;
    asked.current = { key, pages: new Set() };
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, refreshKey, attempt]);

  const onRange = useCallback(
    (from: number, to: number) => {
      view.current = { from, to };
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(load, SETTLE_MS);
    },
    [load],
  );
  useEffect(() => () => window.clearTimeout(timer.current), []);

  return {
    list,
    /** What's showing is the list for other filters, until this one is here. */
    stale: !!list && list.params !== key,
    failed,
    onRange,
    retry: () => {
      setFailed('');
      setAttempt((n) => n + 1);
    },
  };
}

export default function Library({ id, title, collectionType, recent }: { id: string; title: string; collectionType?: string; recent?: true }) {
  const { jf } = useApp();
  // Sort and the Unwatched filter are remembered per library, once they're chosen here.
  const [saved] = useState(() => loadPrefs(id));
  const [sort, setSort] = useState(recent ? RECENT : saved.sort);
  const [unwatched, setUnwatched] = useState(saved.unwatched);
  const chooseSort = (n: number) => {
    setSort(n);
    savePrefs(id, { ...loadPrefs(id), sort: n });
  };
  const chooseUnwatched = (on: boolean) => {
    setUnwatched(on);
    savePrefs(id, { ...loadPrefs(id), unwatched: on });
  };
  const [genre, setGenre] = useState('');
  const [shuffles, setShuffles] = useState(0);
  const [letter, setLetter] = useState('');
  const grid = useRef<GridHandle>(null);
  const area = useRef<HTMLDivElement>(null);
  useTitle(title);

  const genres = useAsync(
    () => jf.get<{ Items: Item[] }>('/Genres', { parentId: id, userId: jf.s.userId }).then((r) => r.Items.map((g) => g.Name)),
    [jf, id],
  );

  const { order, shows } = SORTS[sort];
  const sortBy = (collectionType === 'tvshows' && shows) || SORTS[sort].sortBy;
  const random = sortBy === 'Random';
  const params = {
    parentId: id,
    ...typesFor(collectionType),
    sortBy,
    sortOrder: order,
    isPlayed: unwatched ? false : undefined,
    genres: genre || undefined,
    fields: 'Overview,PrimaryImageAspectRatio,ChildCount,Genres,Taglines,SortName',
    enableTotalRecordCount: true,
  };
  const { list, stale, failed, onRange, retry } = useList(params, random, shuffles);
  useSwap(area, list?.params);
  const total = list?.total ?? 0;
  const items = list?.items;
  const at = useCallback((i: number) => items?.[i], [items]);
  const byTitle = sortBy === 'SortName' && total >= LETTERS_FROM;
  // Which letter you're at: the one picked, or known once the titles there are here.
  const top = useRef(0);
  const picked = useRef(false);
  const onTop = useCallback(
    (i: number) => {
      top.current = i;
      const it = items?.[i];
      if (it) picked.current = false;
      if (it || !picked.current) setLetter(it ? letterOf(it.SortName ?? it.Name) : '');
    },
    [items],
  );
  useEffect(() => onTop(top.current), [onTop]);

  const pick = (l: string) => {
    if (l === '#') return grid.current?.goTo(0);
    // The letter starts after everything sorted before it.
    jf.items({ ...params, nameLessThan: l, limit: 0 }).then(
      (r) => {
        picked.current = true;
        setLetter(l);
        grid.current?.goTo(Math.min(r.TotalRecordCount, total - 1));
      },
      () => undefined,
    );
  };

  const isFolder = !['movies', 'tvshows', 'boxsets'].includes(collectionType || '');
  const filtered = unwatched || !!genre;

  return (
    <div className="page library">
      <div className="page-head">
        <div>
          <h1>{title}</h1>
          <div className="page-count">{list && (random && list.of > total ? `${number(total)} of ${countLabel(list.of)}, picked at random` : countLabel(total))}</div>
        </div>
        <div className="filters">
          {random && (
            <button className="btn glass sm" onClick={() => setShuffles((n) => n + 1)}>
              <ShuffleIcon size={18} /> Shuffle Again
            </button>
          )}
          {!isFolder && !!genres.data?.length && (
            <Picker label="Genre" value={genre} onChange={setGenre} choices={[{ value: '', label: 'All Genres' }, ...genres.data.map((g) => ({ value: g, label: g }))]} />
          )}
          <Picker icon={<SortIcon size={16} />} label="Sort By" value={sort} onChange={chooseSort} choices={SORTS.map((s, i) => ({ value: i, label: s.label }))} />
          <button className={`chip ${unwatched ? 'on' : ''}`} aria-pressed={unwatched} onClick={() => chooseUnwatched(!unwatched)}>
            Unwatched
          </button>
        </div>
      </div>
      {!list && (failed ? <ErrorBox whole title="Couldn’t load this library" detail={failed} onRetry={retry} /> : <SkeletonGrid />)}
      {list && total > 0 && (
        <div ref={area} className={`waits ${stale ? 'stale' : ''}`}>
          <Grid key={list.params} total={total} at={at} onRange={onRange} onTop={byTitle ? onTop : undefined} handle={grid} />
        </div>
      )}
      {list && total === 0 && !stale && (
        filtered ? (
          <Empty
            icon={<LibrariesIcon size={28} />}
            title="Nothing matches these filters"
            text="Clear them to see everything in this library."
            action={
              <button
                className="btn glass"
                onClick={() => {
                  chooseUnwatched(false);
                  setGenre('');
                }}
              >
                Clear Filters
              </button>
            }
          />
        ) : (
          <Empty icon={<LibrariesIcon size={28} />} title="This library is empty" text="Titles added to it on the server show up here." />
        )
      )}
      {/* A part that fails says so where you are, and is asked for again from there. */}
      {list && failed && (
        <div className="grid-error">
          <ErrorBox title="Couldn’t load more" detail={failed} onRetry={retry} />
        </div>
      )}
      {byTitle && !stale && <Letters current={letter} onPick={pick} />}
    </div>
  );
}
