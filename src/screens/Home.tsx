import { useMemo, useState } from 'react';
import { useApp, useAsync, useNow, useRefreshWhenShown, useTitle } from '../ctx';
import type { Item } from '../api/jellyfin';
import Hero, { SkeletonHero } from '../components/Hero';
import LibraryTiles, { SkeletonTiles } from '../components/LibraryTiles';
import Row from '../components/Row';
import ErrorBox from '../components/ErrorBox';
import Empty from '../components/Empty';
import { SkeletonRow } from '../components/Skeleton';
import { DownloadIcon, LibrariesIcon } from '../components/Icons';
import { HAS_DOWNLOADS, useDownloads } from '../downloads';
import { keep, recall, useKept } from '../kept';
import { useOnline } from './Downloads';

export default function Home() {
  const { jf, changed } = useApp();
  const { views } = useNow();
  const refreshKey = useRefreshWhenShown();
  useTitle();

  const resume = useKept('resume', () => jf.resume().then((r) => r.Items), [jf, refreshKey]);
  const nextUp = useKept('nextUp', () => jf.nextUp().then((r) => r.Items), [jf, refreshKey]);
  const picks = usePicks();

  // Continue Watching and Next Up are shown together, like most streaming apps: one card for each show.
  const watching = useMemo(() => {
    const seen = new Set<string>();
    return [...(resume.data ?? []), ...(nextUp.data ?? [])].filter((it) => {
      const key = it.SeriesId || it.Id;
      return !seen.has(key) && seen.add(key);
    });
  }, [resume.data, nextUp.data]);

  // Without the server, what's downloaded still plays (desktop app).
  const downloads = useDownloads();
  const saved = HAS_DOWNLOADS ? downloads.entries.filter((e) => e.state === 'done').length : 0;
  const failed = views.error ?? resume.failed;
  const retry = () => {
    views.reload();
    changed();
    if (!picks.data) picks.reload();
  };
  const nothing = views.status === 'ready' && !views.items.length;

  return (
    <div className="home">
      {picks.data?.length ? <Hero items={picks.data} /> : picks.loading && !failed && !nothing ? <SkeletonHero /> : <div className="hero-none" />}
      <div className="rows">
        {failed &&
          (saved > 0 ? (
            <OfflineNote saved={saved} onRetry={retry} />
          ) : (
            <ErrorBox title={resume.data ? 'Couldn’t reach your server. This is from last time.' : 'Couldn’t load your library.'} detail={failed} onRetry={retry} />
          ))}
        {!resume.data && resume.loading ? (
          <SkeletonRow title="Continue Watching" variant="landscape" count={6} />
        ) : (
          <Row title="Continue Watching" items={watching} variant="landscape" playOnClick />
        )}
        {views.items.filter((v) => v.CollectionType !== 'boxsets').map((v) => <Latest key={v.Id} view={v} quiet={!!failed} />)}
        {views.status === 'loading' && <SkeletonRow />}
        {!nothing && !(views.status === 'error') && (
          <section className="row">
            <div className="row-head">
              <h2>Libraries</h2>
            </div>
            {views.status === 'loading' ? <SkeletonTiles /> : <LibraryTiles libs={views.items} />}
          </section>
        )}
        {nothing && (
          <Empty
            icon={<LibrariesIcon size={28} />}
            title="No movies or shows yet"
            text="Libraries of movies, shows and other videos on your server show up here."
            action={
              <button className="btn glass sm" onClick={retry}>
                Check Again
              </button>
            }
          />
        )}
      </div>
    </div>
  );
}

/** What's new in one library. `quiet` leaves out its own error when Home already says the server can't be reached. */
function Latest({ view, quiet }: { view: Item; quiet: boolean }) {
  const { jf, go } = useApp();
  const refreshKey = useRefreshWhenShown();
  const latest = useKept(`latest.${view.Id}`, () => jf.latest(view.Id), [jf, view.Id, refreshKey]);
  const title = `Recently Added in ${view.Name}`;
  if (latest.error) return quiet ? null : <ErrorBox title={`Couldn’t load what’s new in ${view.Name}.`} detail={latest.error} onRetry={latest.reload} />;
  if (!latest.data) return <SkeletonRow title={title} />;
  return (
    <Row
      title={title}
      items={latest.data}
      action={
        <button className="btn link small" onClick={() => go({ name: 'library', id: view.Id, title: view.Name, collectionType: view.CollectionType })}>
          See All
        </button>
      }
    />
  );
}

/**
 * The picks at the top: random titles not watched yet, with artwork. Home opens with those of last time,
 * less any watched or removed since, so there's no wait; the new ones are for next time.
 */
function usePicks() {
  const { jf } = useApp();
  const [before] = useState(() => {
    const items = recall(jf.s, 'picks');
    return items?.length ? items : undefined;
  });
  return useAsync(
    async () => {
      const next = jf
        .items({
          recursive: true,
          includeItemTypes: 'Movie,Series',
          sortBy: 'Random',
          limit: 6,
          imageTypes: 'Backdrop',
          isPlayed: false,
          hasOverview: true,
        })
        .then((r) => {
          keep(jf.s, 'picks', r.Items);
          return r.Items;
        });
      if (!before) return next;
      const still = (await jf.items({ ids: before.map((x) => x.Id).join(',') })).Items;
      const left = before.filter((x) => still.some((y) => y.Id === x.Id && !y.UserData?.Played));
      return left.length ? left : next;
    },
    [jf],
    before,
  );
}

/** Home without the server (desktop app): downloaded titles still play, and Downloads is a click away. */
function OfflineNote({ saved, onRetry }: { saved: number; onRetry: () => void }) {
  const { place } = useApp();
  const online = useOnline();
  return (
    <section className="offline-note" role="status">
      <h2>{online ? 'Can’t reach your server' : 'You’re offline'}</h2>
      <p>Downloaded titles play as usual, and where you stop is sent to the server when it’s back.</p>
      <div className="btns">
        <button className="btn primary" onClick={() => place({ name: 'downloads' })}>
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
