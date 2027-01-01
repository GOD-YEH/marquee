import { useCallback, useMemo, useRef, useState } from 'react';
import { useApp, useArrive, useAsync, useNow, useRefreshWhenShown, useShown, useTitle } from '../ctx';
import type { Item } from '../api/jellyfin';
import Hero, { SkeletonHero } from '../components/Hero';
import LibraryTiles, { SkeletonTiles } from '../components/LibraryTiles';
import Row, { RowHead } from '../components/Row';
import ErrorBox from '../components/ErrorBox';
import Empty from '../components/Empty';
import { SkeletonRow } from '../components/Skeleton';
import { DownloadIcon, LibrariesIcon } from '../components/Icons';
import { useDownloads } from '../downloads';
import { keep, recall, useKept } from '../kept';
import { useRoom } from '../motion';
import { around, choose, RANDOM, remember } from '../picks';
import { useAway } from '../reach';
import { useSavedTitles } from '../titles';
import { notify } from '../toast';
import { continueWatching, removal, toAsk } from '../watching';
import { isDone, watchlist } from '../watchlist';
import { useOnline } from './Downloads';

export default function Home() {
  const { changed } = useApp();
  const { views } = useNow();
  useTitle();

  const { resume, watching, ready, remove } = useWatching();
  const later = useWatchlist(watching);
  const picks = usePicks();

  // Without the server, what's downloaded still plays (desktop app).
  const saved = useDownloads((d) => d.entries.filter((e) => e.state === 'done' && !e.away).length);
  const failed = views.error ?? resume.failed;
  // Also when nothing failed because all of it could be shown from last time.
  const away = useAway();
  const lost = !!failed || (away && !!resume.data);
  const retry = () => {
    views.reload();
    changed();
    if (!picks.data) picks.reload();
  };
  const nothing = views.status === 'ready' && !views.items.length;
  const rows = useRef<HTMLDivElement>(null);
  useRoom(rows, `${lost} ${watching.length > 0} ${later.length > 0}`);

  return (
    <div className="home">
      {picks.data?.length ? <Hero items={picks.data} onShow={picks.onShow} /> : picks.loading && !failed && !nothing ? <SkeletonHero /> : <div className="hero-none" />}
      <div className="rows" ref={rows}>
        {lost &&
          (saved > 0 ? (
            <OfflineNote saved={saved} onRetry={retry} />
          ) : (
            <ErrorBox title={resume.data ? 'Couldn’t reach your server' : 'Couldn’t load your library'} detail={resume.data ? 'What you see is from last time. Marquee keeps trying.' : failed} onRetry={retry} />
          ))}
        {ready ? (
          <Row title="Continue Watching" items={watching} variant="landscape" playOnClick onRemove={remove} />
        ) : (
          <SkeletonRow title="Continue Watching" variant="landscape" count={6} />
        )}
        {ready && <Row title="Watchlist" items={later} />}
        {views.items.filter((v) => v.CollectionType !== 'boxsets').map((v) => <Latest key={v.Id} view={v} quiet={lost} />)}
        {views.status === 'loading' && <SkeletonRow />}
        {!nothing && !(views.status === 'error') && (
          <section className="row">
            <RowHead title="Libraries" />
            {views.status === 'loading' ? <SkeletonTiles /> : <LibraryTiles libs={views.items} />}
          </section>
        )}
        {nothing && (
          <Empty
            icon={<LibrariesIcon size={28} />}
            title="No movies or shows yet"
            text="Libraries of movies, shows and other videos on your server show up here."
            action={
              <button className="btn glass" onClick={retry}>
                Check Again
              </button>
            }
          />
        )}
      </div>
    </div>
  );
}

/** Continue Watching (src/watching.ts). What's taken out goes at once, and is back with a message if the server says no. */
function useWatching() {
  const { jf, changed } = useApp();
  const refreshKey = useRefreshWhenShown();
  const removed = useKept<string>('removed', () => jf.removed(), [jf, refreshKey]);
  // Taken out just now, which the server may not know yet.
  const [mine, setMine] = useState<string[]>([]);
  const most = toAsk(removed.data);
  const resume = useKept('resume', () => jf.resume(most).then((r) => r.Items), [jf, refreshKey, most]);
  const nextUp = useKept('nextUp', () => jf.nextUp(most).then((r) => r.Items), [jf, refreshKey, most]);
  const [halfway, next] = [resume.data ?? NONE, nextUp.data ?? NONE];
  const watching = useMemo(() => continueWatching(halfway, next, [...(removed.data ?? []), ...mine]), [halfway, next, removed.data, mine]);
  const remove = useCallback(
    (it: Item) => {
      const one = removal(it, halfway, next);
      setMine((m) => [...m, one]);
      notify('Removed until you play it again');
      jf.takeOut(one).then(
        (all) => {
          // Home may have been left by now: it opens with this.
          keep(jf.s, 'removed', all);
          changed();
        },
        (e) => {
          setMine((m) => m.filter((x) => x !== one));
          notify(`Couldn’t update Continue Watching. ${e?.message || e}`, 'error');
        },
      );
    },
    [jf, changed, halfway, next],
  );
  // On a new device what was taken out isn't known yet: it would show for a moment.
  const ready = (!!resume.data || !resume.loading) && (!!removed.data || !removed.loading);
  return { resume, watching, ready, remove };
}
const NONE: Item[] = [];

/** What's saved for later (src/watchlist.ts), without what's in Continue Watching. What changes here shows at once. */
function useWatchlist(watching: Item[]) {
  const { jf } = useApp();
  const refreshKey = useRefreshWhenShown();
  const load = async () => {
    const items = await jf.saved();
    // What was watched a while ago is off the list, and the server needn't say it again each time.
    for (const it of items) if (isDone(it.UserData ?? {}, Date.now())) void jf.setSaved(it.Id, undefined).catch(() => undefined);
    return items;
  };
  const list = useKept('watchlist', load, [jf, refreshKey]);
  const all = useSavedTitles(list.data ?? NONE);
  return useMemo(() => watchlist(all, watching), [all, watching]);
}

/** What's new in one library. `quiet` leaves out its own error when Home already says the server can't be reached. */
function Latest({ view, quiet }: { view: Item; quiet: boolean }) {
  const { jf, go } = useApp();
  const refreshKey = useRefreshWhenShown();
  const latest = useKept(`latest.${view.Id}`, () => jf.latest(view.Id), [jf, view.Id, refreshKey]);
  const title = `Recently Added in ${view.Name}`;
  if (latest.error) return quiet ? null : <ErrorBox title={`Couldn’t load what’s new in ${view.Name}`} detail={latest.error} onRetry={latest.reload} />;
  if (!latest.data) return <SkeletonRow title={title} />;
  return <Row title={title} items={latest.data} onOpen={() => go({ name: 'library', id: view.Id, title: view.Name, collectionType: view.CollectionType, recent: true })} />;
}

/**
 * The picks at the top (src/picks.ts). Home opens with some of what came last time, so there's no wait, and what comes
 * now is for the next time it's come back to. Then the one that's showing stays until its time is up; after a reload it
 * makes way at once.
 */
function usePicks() {
  const { jf } = useApp();
  const { asked } = useNow();
  const refreshKey = useRefreshWhenShown();
  const shown = useShown();
  /** How often it was come back to, from another page. */
  const visits = useRef({ n: 0, shown });
  if (shown && !visits.current.shown) visits.current.n++;
  visits.current.shown = shown;
  // A reload of another page is none of this one.
  const heard = useRef(asked);
  if (!shown) heard.current = asked;

  const up = useRef<Item[]>([]);
  const showing = useRef<Item>();
  /** Puts others up. */
  const change = (all: boolean) => {
    const before = recall<string>(jf.s, 'picked') ?? [];
    up.current = around(up.current, all ? undefined : showing.current, choose(recall(jf.s, 'picks') ?? [], before));
    keep(jf.s, 'picked', remember(before, up.current));
    return up.current;
  };
  const [before] = useState(() => (change(true).length ? up.current : undefined));
  const opened = useRef(false);
  const picks = useAsync(
    async () => {
      const [first, all] = [!opened.current, heard.current !== asked];
      opened.current = true;
      heard.current = asked;
      const random = jf.items(RANDOM).then((r) => keep(jf.s, 'picks', r.Items));
      if (!up.current.length) return random.then(() => change(true));
      random.catch(() => undefined);
      if (!first) return change(all);
      // Some may be gone from the server since last time.
      const still = (await jf.items({ ids: up.current.map((x) => x.Id).join(',') })).Items;
      up.current = up.current.filter((x) => still.some((y) => y.Id === x.Id));
      return up.current.length ? up.current : random.then(() => change(true));
    },
    [jf, refreshKey, visits.current.n],
    before,
  );
  return { ...picks, onShow: useCallback((it: Item) => void (showing.current = it), []) };
}

/** Home without the server (desktop app): downloaded titles still play, and Downloads is a click away. */
function OfflineNote({ saved, onRetry }: { saved: number; onRetry: () => void }) {
  const { place } = useApp();
  const online = useOnline();
  const arrive = useArrive();
  return (
    <section className={`offline-note ${arrive}`} role="status">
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
