import { useCallback, useEffect, useRef, useState } from 'react';
import type { Item } from '../api/jellyfin';
import { useApp, useAsync } from '../ctx';
import Card from '../components/Card';
import ErrorBox from '../components/ErrorBox';
import { SkeletonGrid } from '../components/Skeleton';
import Empty from '../components/Empty';
import { LibrariesIcon } from '../components/Icons';

const PAGE = 60;

const SORTS: { label: string; sortBy: string; order: 'Ascending' | 'Descending' }[] = [
  { label: 'Title', sortBy: 'SortName', order: 'Ascending' },
  { label: 'Recently Added', sortBy: 'DateCreated,SortName', order: 'Descending' },
  { label: 'Release Date', sortBy: 'PremiereDate,ProductionYear,SortName', order: 'Descending' },
  { label: 'Rating', sortBy: 'CommunityRating,SortName', order: 'Descending' },
  { label: 'Random', sortBy: 'Random', order: 'Ascending' },
];

function typesFor(collectionType?: string) {
  switch (collectionType) {
    case 'movies':
      return { includeItemTypes: 'Movie', recursive: true };
    case 'tvshows':
      return { includeItemTypes: 'Series', recursive: true };
    case 'boxsets':
      return { includeItemTypes: 'BoxSet', recursive: true };
    case 'boxset-items':
      return { recursive: false };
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

export default function Library({ id, title, collectionType }: { id: string; title: string; collectionType?: string }) {
  const { jf, refreshKey } = useApp();
  // Sort and the Unwatched filter are remembered per library.
  const [saved] = useState(() => loadPrefs(id));
  const [sort, setSort] = useState(saved.sort);
  const [unwatched, setUnwatched] = useState(saved.unwatched);
  useEffect(() => savePrefs(id, { sort, unwatched }), [id, sort, unwatched]);
  const [genre, setGenre] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const sentinel = useRef<HTMLDivElement>(null);
  const gen = useRef(0);

  const genres = useAsync(
    () => jf.get<{ Items: Item[] }>('/Genres', { parentId: id, userId: jf.s.userId }).then((r) => r.Items.map((g) => g.Name)),
    [jf, id],
  );

  const query = useCallback(
    (start: number, limit = PAGE) => {
      const s = SORTS[sort];
      return jf.items({
        parentId: id,
        ...typesFor(collectionType),
        sortBy: s.sortBy,
        sortOrder: s.order,
        startIndex: start,
        limit,
        isPlayed: unwatched ? false : undefined,
        genres: genre || undefined,
        enableTotalRecordCount: true,
      });
    },
    [jf, id, collectionType, sort, unwatched, genre],
  );

  // Reset on filter change.
  useEffect(() => {
    const g = ++gen.current;
    setItems([]);
    setTotal(null);
    setError('');
    setLoading(true);
    query(0)
      .then((r) => {
        if (g !== gen.current) return;
        setItems(r.Items);
        setTotal(r.TotalRecordCount);
      })
      .catch((e) => g === gen.current && setError(e.message))
      .finally(() => g === gen.current && setLoading(false));
  }, [query, attempt]);

  // After playback or a change from the actions menu, refresh what's loaded in place, keeping the scroll position.
  const firstRefresh = useRef(true);
  const loaded = useRef(0);
  loaded.current = items.length;
  useEffect(() => {
    if (firstRefresh.current) {
      firstRefresh.current = false;
      return;
    }
    const g = gen.current;
    query(0, Math.max(loaded.current, PAGE))
      .then((r) => {
        if (g !== gen.current) return;
        setItems(r.Items);
        setTotal(r.TotalRecordCount);
      })
      .catch(() => {
        // Keep showing what we have; the next change will try again.
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const loadMore = useCallback(() => {
    if (loading || total == null || items.length >= total) return;
    const g = gen.current;
    setLoading(true);
    query(items.length)
      // Random order is new on every request, so a later page can repeat titles already shown.
      .then((r) => g === gen.current && setItems((prev) => [...prev, ...r.Items.filter((it) => !prev.some((p) => p.Id === it.Id))]))
      .catch((e) => g === gen.current && setError(e.message))
      .finally(() => g === gen.current && setLoading(false));
  }, [loading, total, items.length, query]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es[0].isIntersecting && loadMore(), { rootMargin: '800px' });
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore]);

  const isFolder = !['movies', 'tvshows', 'boxsets'].includes(collectionType || '');

  return (
    <div className="page library">
      <div className="page-head">
        <div>
          <h1>{title}</h1>
          {total != null && <div className="muted">{total === 1 ? '1 item' : `${total.toLocaleString()} items`}</div>}
        </div>
        <div className="filters">
          {!isFolder && genres.data && genres.data.length > 0 && (
            <select value={genre} onChange={(e) => setGenre(e.target.value)} aria-label="Genre">
              <option value="">All Genres</option>
              {genres.data.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          )}
          <select value={sort} onChange={(e) => setSort(Number(e.target.value))} aria-label="Sort by">
            {SORTS.map((s, i) => (
              <option key={s.label} value={i}>
                {s.label}
              </option>
            ))}
          </select>
          <button className={`chip ${unwatched ? 'on' : ''}`} aria-pressed={unwatched} onClick={() => setUnwatched((u) => !u)}>
            Unwatched
          </button>
        </div>
      </div>
      {error && items.length === 0 && <ErrorBox title="Couldn't load this library." detail={error} onRetry={() => setAttempt((n) => n + 1)} />}
      <div className="grid">
        {items.map((it) => (
          <Card key={it.Id} item={it} />
        ))}
      </div>
      {!loading && total === 0 && (
        unwatched || genre ? (
          <Empty
            icon={<LibrariesIcon size={28} />}
            title="Nothing matches these filters"
            text="Clear them to see everything in this library."
            action={
              <button
                className="btn glass sm"
                onClick={() => {
                  setUnwatched(false);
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
      {loading && items.length === 0 && !error && <SkeletonGrid />}
      {loading && items.length > 0 && <div className="spinner center" />}
      {/* A later page that fails says so where you are, at the end of the list, and picks up from there. */}
      {error && items.length > 0 && (
        <ErrorBox
          title="Couldn't load more."
          detail={error}
          onRetry={() => {
            setError('');
            loadMore();
          }}
        />
      )}
      {!error && <div ref={sentinel} style={{ height: 1 }} />}
    </div>
  );
}
