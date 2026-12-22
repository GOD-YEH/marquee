import { useMemo } from 'react';
import type { Item } from '../api/jellyfin';
import { useApp, useAsync, useRefreshWhenShown, useTitle } from '../ctx';
import Row from '../components/Row';
import ErrorBox from '../components/ErrorBox';
import { SkeletonRow } from '../components/Skeleton';
import type { CardVariant } from '../components/Card';
import Empty from '../components/Empty';
import { HeartIcon } from '../components/Icons';

const GROUPS: { types: string[]; title: string; variant: CardVariant }[] = [
  { types: ['Movie'], title: 'Movies', variant: 'poster' },
  { types: ['Series', 'Season'], title: 'TV Shows', variant: 'poster' },
  { types: ['Episode'], title: 'Episodes', variant: 'landscape' },
  { types: ['BoxSet'], title: 'Collections', variant: 'poster' },
  { types: ['Video', 'MusicVideo'], title: 'Videos', variant: 'landscape' },
  { types: ['Person'], title: 'People', variant: 'poster' },
];

/** Episodes in watching order: by show, then season, then episode. */
const byEpisode = (a: Item, b: Item) =>
  (a.SeriesName || '').localeCompare(b.SeriesName || '') ||
  (a.ParentIndexNumber ?? 0) - (b.ParentIndexNumber ?? 0) ||
  (a.IndexNumber ?? 0) - (b.IndexNumber ?? 0);

export default function Favorites() {
  const { jf } = useApp();
  const refreshKey = useRefreshWhenShown();
  useTitle('Favorites');
  const fav = useAsync(async () => {
    const [items, people] = await Promise.all([jf.favorites(), jf.favoritePeople().catch(() => [] as Item[])]);
    return [...items, ...people];
  }, [jf, refreshKey]);
  const all = fav.data;
  const groups = useMemo(
    () =>
      GROUPS.map((g) => {
        const items = (all ?? []).filter((it) => g.types.includes(it.Type));
        return { ...g, items: g.types.includes('Episode') ? items.sort(byEpisode) : items };
      }),
    [all],
  );

  return (
    <div className="page favorites">
      <div className="page-head">
        <div>
          <h1>Favorites</h1>
          <div className="muted page-count">{!!all?.length && (all.length === 1 ? '1 item' : `${all.length.toLocaleString()} items`)}</div>
        </div>
      </div>
      {fav.loading && !all && (
        <>
          <SkeletonRow title="Movies" />
          <SkeletonRow title="TV Shows" />
        </>
      )}
      {fav.error && <ErrorBox title="Couldn't load your favorites." detail={fav.error} onRetry={fav.reload} />}
      {all?.length === 0 && (
        <Empty icon={<HeartIcon size={28} />} title="No favorites yet" text="Add movies, shows and episodes with the heart on their pages, and they'll be here." />
      )}
      {groups.map((g) => (
        <Row key={g.title} title={g.title} items={g.items} variant={g.variant} />
      ))}
    </div>
  );
}
