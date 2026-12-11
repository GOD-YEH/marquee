import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Jellyfin, setDeviceId, TICKS_PER_SECOND, type Item, type Session } from './api/jellyfin';
import { Ctx, type PlayOptions, type Route } from './ctx';
import Nav from './components/Nav';
import UpdateBanner from './components/UpdateBanner';
import Login, { type Relogin } from './screens/Login';
import Home from './screens/Home';
import Library from './screens/Library';
import Detail from './screens/Detail';
import Search from './screens/Search';
import Favorites from './screens/Favorites';
import Person from './screens/Person';
import Settings from './screens/Settings';
import './styles.css';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [views, setViews] = useState<Item[]>([]);
  const [toast, setToast] = useState<{ msg: string; kind: 'info' | 'error' } | null>(null);
  /** Set when the server signed us out, so the sign-in screen can keep the server and username. */
  const [relogin, setRelogin] = useState<Relogin | null>(null);
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;

  // The server rejected the saved token (expired, revoked, password changed):
  // go back to sign-in instead of leaving every screen showing errors.
  const expire = useCallback(() => {
    const cur = sessionRef.current;
    if (!cur) return; // several requests can fail at once; handle the first
    sessionRef.current = null;
    window.marquee.session.set(null);
    window.marquee.player.stop();
    setRelogin({ server: cur.server, serverName: cur.serverName, userName: cur.userName });
    setSession(null);
    setStack([{ name: 'home' }]);
    setToast(null);
  }, []);

  const jf = useMemo(() => (session ? new Jellyfin(session, expire) : null), [session, expire]);
  const route = stack[stack.length - 1];

  useEffect(() => {
    (async () => {
      const settings = await window.marquee.settings.get();
      setDeviceId(settings.deviceId);
      const s = await window.marquee.session.get();
      if (s) {
        // Validate the stored token; drop it if the server rejects it.
        try {
          await new Jellyfin(s).get('/Users/Me');
          setSession(s);
        } catch (e: any) {
          if (e?.status === 401) {
            await window.marquee.session.set(null);
            setRelogin({ server: s.server, serverName: s.serverName, userName: s.userName });
          } else setSession(s); // server offline: keep the session, screens will show errors
        }
      }
      setBooting(false);
    })();
  }, []);

  useEffect(() => {
    if (!jf) return;
    jf.views()
      .then((r) => setViews(r.Items))
      .catch(() => setViews([]));
  }, [jf]);

  useEffect(
    () =>
      window.marquee.player.onEvent((e) => {
        if (e.type === 'ended') setRefreshKey((k) => k + 1);
        if (e.type === 'error') setToast({ msg: e.message, kind: 'error' });
      }),
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === 'error' ? 7000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const go = useCallback((r: Route) => {
    setStack((s) => (r.name === 'home' ? [r] : [...s, r]));
    window.scrollTo({ top: 0 });
  }, []);
  const back = useCallback(() => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if ((e.key === 'Escape' || (e.key === 'Backspace' && tag !== 'INPUT')) && stack.length > 1) back();
      if (e.key === 'BrowserBack' || (e.altKey && e.key === 'ArrowLeft')) back();
    };
    const onMouse = (e: MouseEvent) => {
      if (e.button === 3) back();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mouseup', onMouse);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mouseup', onMouse);
    };
  }, [back, stack.length]);

  const play = useCallback(
    async (item: Item, opts: PlayOptions = {}) => {
      if (!jf || !session) return;
      try {
        let target = item;
        // Series / season: play the next-up episode (or the first one).
        if (item.Type === 'Series' || item.Type === 'Season') {
          const seriesId = item.Type === 'Series' ? item.Id : item.SeriesId!;
          let ep: Item | undefined;
          if (item.Type === 'Series') ep = (await jf.nextUp(1, seriesId)).Items[0];
          if (!ep) {
            const seasonId = item.Type === 'Season' ? item.Id : (await jf.seasons(seriesId)).Items[0]?.Id;
            if (seasonId) {
              const eps = (await jf.episodes(seriesId, seasonId)).Items;
              ep = eps.find((x) => !x.UserData?.Played) || eps[0];
            }
          }
          if (!ep) throw new Error('No episodes found.');
          target = ep;
        }
        const pos = target.UserData?.PlaybackPositionTicks || 0;
        setToast({ msg: `Starting ${target.Name}…`, kind: 'info' });
        const r = await window.marquee.player.play({
          session,
          itemId: target.Id,
          // Track/version choices only apply to the exact item they were made for.
          mediaSourceId: target === item ? opts.mediaSourceId : undefined,
          audioIndex: target === item ? opts.audioIndex : undefined,
          subtitleIndex: target === item ? opts.subtitleIndex : undefined,
          remember: target === item ? opts.remember : undefined,
          startTicks: !opts.fromStart && pos > 30 * TICKS_PER_SECOND ? pos : undefined,
        });
        if (r.ok) setToast(null);
        else if (r.status === 401) expire();
        else setToast({ msg: r.error || 'Playback failed', kind: 'error' });
      } catch (e: any) {
        if (e?.status !== 401) setToast({ msg: e?.message || String(e), kind: 'error' });
      }
    },
    [jf, session, expire],
  );

  const signOut = useCallback(async () => {
    await jf?.logout();
    await window.marquee.session.set(null);
    setRelogin(null);
    setSession(null);
    setStack([{ name: 'home' }]);
  }, [jf]);

  if (booting)
    return (
      <div className="boot">
        <div className="spinner" role="status" aria-label="Loading" />
      </div>
    );

  if (!session || !jf)
    return (
      <Login
        relogin={relogin}
        onLogin={async (s) => {
          await window.marquee.session.set(s);
          setRelogin(null);
          setSession(s);
        }}
      />
    );

  return (
    <Ctx.Provider value={{ jf, route, go, back, play, refreshKey, views, signOut }}>
      <Nav canGoBack={stack.length > 1} />
      <main key={stack.length + ':' + JSON.stringify(route)} className="screen">
        {route.name === 'home' && <Home />}
        {route.name === 'library' && <Library {...route} />}
        {route.name === 'detail' && <Detail id={route.id} seasonId={route.seasonId} />}
        {route.name === 'person' && <Person id={route.id} title={route.title} />}
        {route.name === 'search' && <Search />}
        {route.name === 'favorites' && <Favorites />}
        {route.name === 'settings' && <Settings />}
      </main>
      {toast && (
        <div className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          {toast.msg}
        </div>
      )}
      <UpdateBanner />
    </Ctx.Provider>
  );
}
