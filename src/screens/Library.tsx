import { useCallback, useEffect, useRef, useState } from 'react';
import type { Item } from '../api/jellyfin';
import { useApp, useAsync } from '../ctx';
import Card from '../components/Card';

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

export default function Library({ id, title, collectionType }: { id: string; title: string; collectionType?: string }) {
  const { jf, refreshKey } = useApp();
  const [sort, setSort] = useState(0);
  const [unwatched, setUnwatched] = useState(false);
  const [genre, setGenre] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const sentinel = useRef<HTMLDivElement>(null);
  const gen = useRef(0);

  const genres = useAsync(
    () => jf.get<{ Items: Item[] }>('/Genres', { parentId: id, userId: jf.s.userId }).then((r) => r.Items.map((g) => g.Name)),
    [jf, id],
  );

  const query = useCallback(
    (start: number) => {
      const s = SORTS[sort];
      return jf.items({
        parentId: id,
        ...typesFor(collectionType),
        sortBy: s.sortBy,
        sortOrder: s.order,
        startIndex: start,
        limit: PAGE,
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
  }, [query, refreshKey]);

  const loadMore = useCallback(() => {
    if (loading || total == null || items.length >= total) return;
    const g = gen.current;
    setLoading(true);
    query(items.length)
      .then((r) => g === gen.current && setItems((prev) => [...prev, ...r.Items]))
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
      {error && <div className="error-box" role="alert">Couldn't load this library: {error}</div>}
      <div className="grid">
        {items.map((it) => (
          <Card key={it.Id} item={it} />
        ))}
      </div>
      {!loading && total === 0 && (
        <div className="empty">
          {unwatched || genre ? (
            <>
              Nothing matches these filters.
              <div>
                <button
                  className="btn glass sm"
                  onClick={() => {
                    setUnwatched(false);
                    setGenre('');
                  }}
                >
                  Clear Filters
                </button>
              </div>
            </>
          ) : (
            'This library is empty.'
          )}
        </div>
      )}
      {loading && <div className="spinner center" />}
      <div ref={sentinel} style={{ height: 1 }} />
    </div>
  );
}
