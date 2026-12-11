import { useApp, useAsync } from '../ctx';
import type { Item } from '../api/jellyfin';
import Hero from '../components/Hero';
import Row from '../components/Row';
import ErrorBox from '../components/ErrorBox';
import { SkeletonRow } from '../components/Skeleton';

const MEDIA_LIBS = new Set(['movies', 'tvshows', 'homevideos', 'musicvideos', 'mixed', undefined]);

export default function Home() {
  const { jf, views, refreshKey, go } = useApp();

  const resume = useAsync(() => jf.resume(), [jf, refreshKey]);
  const nextUp = useAsync(() => jf.nextUp(), [jf, refreshKey]);

  const libs = views.filter((v) => MEDIA_LIBS.has(v.CollectionType));
  const latest = useAsync(
    async () => {
      const lists = await Promise.all(libs.map((v) => jf.latest(v.Id, 20).catch(() => [] as Item[])));
      return libs.map((v, i) => ({ view: v, items: lists[i] }));
    },
    [jf, views.length, refreshKey],
  );

  const hero = useAsync(
    () =>
      jf
        .items({
          recursive: true,
          includeItemTypes: 'Movie,Series',
          sortBy: 'Random',
          limit: 6,
          imageTypes: 'Backdrop',
          isPlayed: false,
          hasOverview: true,
        })
        .then((r) => r.Items),
    [jf],
  );

  // Continue Watching and Next Up are shown together, like most streaming apps.
  const seen = new Set<string>();
  const continueItems = [...(resume.data?.Items || []), ...(nextUp.data?.Items || [])].filter((it) => {
    const key = it.SeriesId || it.Id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const loading = resume.loading && nextUp.loading && latest.loading;

  return (
    <div className="home">
      <Hero items={hero.data || []} />
      <div className="rows">
        {loading && (
          <>
            <SkeletonRow variant="landscape" count={5} />
            <SkeletonRow />
          </>
        )}
        {resume.error && (
        <ErrorBox
          title="Couldn't load your library."
          detail={resume.error}
          onRetry={() => {
            resume.reload();
            nextUp.reload();
            latest.reload();
          }}
        />
      )}
        <Row title="Continue Watching" items={continueItems} variant="landscape" playOnClick />
        {latest.data?.map(({ view, items }) => (
          <Row
            key={view.Id}
            title={`Recently Added in ${view.Name}`}
            items={items}
            action={
              <button
                className="btn link small"
                onClick={() => go({ name: 'library', id: view.Id, title: view.Name, collectionType: view.CollectionType })}
              >
                See All
              </button>
            }
          />
        ))}
        {libs.length > 0 && <LibraryTiles libs={views} />}
      </div>
    </div>
  );
}

function LibraryTiles({ libs }: { libs: Item[] }) {
  const { jf, go } = useApp();
  return (
    <section className="row">
      <div className="row-head">
        <h2>Libraries</h2>
      </div>
      <div className="tiles">
        {libs.map((v) => (
          <button
            key={v.Id}
            className="tile"
            onClick={() => go({ name: 'library', id: v.Id, title: v.Name, collectionType: v.CollectionType })}
            style={{ backgroundImage: `url("${jf.image(v.Id, 'Primary', v.ImageTags?.Primary, { maxWidth: 600 }) || ''}")` }}
          >
            <span>{v.Name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
