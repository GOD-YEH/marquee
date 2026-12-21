import { useApp, useAsync } from '../ctx';
import type { Item } from '../api/jellyfin';
import Hero from '../components/Hero';
import LibraryTiles from '../components/LibraryTiles';
import Row from '../components/Row';
import ErrorBox from '../components/ErrorBox';
import { SkeletonRow } from '../components/Skeleton';
import { DownloadIcon } from '../components/Icons';
import { HAS_DOWNLOADS, useDownloads } from '../downloads';
import { useOnline } from './Downloads';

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
  const retry = () => {
    resume.reload();
    nextUp.reload();
    latest.reload();
    hero.reload();
  };
  // Without the server, what's downloaded still plays (desktop app).
  const downloads = useDownloads();
  const saved = HAS_DOWNLOADS ? downloads.entries.filter((e) => e.state === 'done').length : 0;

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
        {resume.error && saved > 0 ? (
          <OfflineNote saved={saved} detail={resume.error} onRetry={retry} />
        ) : (
          resume.error && <ErrorBox title="Couldn't load your library." detail={resume.error} onRetry={retry} />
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
        {libs.length > 0 && (
          <section className="row">
            <div className="row-head">
              <h2>Libraries</h2>
            </div>
            <LibraryTiles libs={views} />
          </section>
        )}
      </div>
    </div>
  );
}

/** Home without the server (desktop app): downloaded titles still play, and Downloads is a click away. */
function OfflineNote({ saved, detail, onRetry }: { saved: number; detail: string; onRetry: () => void }) {
  const { go } = useApp();
  const online = useOnline();
  return (
    <section className="offline-note" role="status">
      <h2>{online ? "Can't reach your server" : "You're offline"}</h2>
      <p>
        {online ? `${detail} ` : ''}Downloaded titles play as usual, and where you stop is sent to the server when it's back.
      </p>
      <div className="btns">
        <button className="btn primary" onClick={() => go({ name: 'downloads' })}>
          <DownloadIcon size={18} /> Go to Downloads
          <span className="btn-sub">{saved === 1 ? '1 title' : `${saved} titles`}</span>
        </button>
        <button className="btn glass" onClick={onRetry}>
          Try Again
        </button>
      </div>
    </section>
  );
}
