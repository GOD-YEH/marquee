import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Jellyfin, setDeviceId, TICKS_PER_SECOND, type Item, type Session } from './api/jellyfin';
import { Ctx, type PlayOptions, type Route } from './ctx';
import Nav from './components/Nav';
import UpdateBanner from './components/UpdateBanner';
import ItemMenu, { type MenuAt } from './components/ItemMenu';
import Login, { type Relogin } from './screens/Login';
import Home from './screens/Home';
import Library from './screens/Library';
import Detail from './screens/Detail';
import Search from './screens/Search';
import Favorites from './screens/Favorites';
import Person from './screens/Person';
import Settings from './screens/Settings';
import './styles.css';

/** How many screens stay mounted behind the current one. */
const KEEP_ALIVE = 5;

export default function App() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [views, setViews] = useState<Item[]>([]);
  const [toast, setToast] = useState<{ msg: string; kind: 'info' | 'error' } | null>(null);
  /** Set when the server signed us out, so the sign-in screen can keep the server and username. */
  const [relogin, setRelogin] = useState<Relogin | null>(null);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  /** Item names for the window title, filled in as detail screens load. */
  const [names, setNames] = useState<Record<string, string>>({});
  /** Scroll position of each screen in the stack, so going back lands where you were. */
  const scrolls = useRef<number[]>([]);
  const wentBack = useRef(false);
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

  // Libraries drive the nav and Home. If the server is offline at launch, keep trying (5 s, doubling
  // to a minute) so they appear on their own once it's back instead of staying empty until a restart.
  useEffect(() => {
    setViews([]); // never show the last account's libraries under a new sign-in
    if (!jf) return;
    let alive = true;
    let timer = 0;
    let delay = 5000;
    const load = () =>
      jf
        .views()
        .then((r) => alive && setViews(r.Items))
        .catch(() => {
          if (!alive) return;
          timer = window.setTimeout(load, delay);
          delay = Math.min(delay * 2, 60000);
        });
    load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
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

  const stackRef = useRef(stack);
  stackRef.current = stack;
  const go = useCallback((r: Route) => {
    const s = stackRef.current;
    // Already on this screen (e.g. its tab clicked again): just scroll back to the top.
    if (JSON.stringify(s[s.length - 1]) === JSON.stringify(r)) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    scrolls.current[s.length - 1] = window.scrollY;
    wentBack.current = false;
    setStack(r.name === 'home' ? [r] : [...s, r]);
  }, []);
  const back = useCallback(() => {
    wentBack.current = true;
    setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
  }, []);

  // New screens open at the top; going back returns to where that screen was scrolled.
  useLayoutEffect(() => {
    const y = wentBack.current ? (scrolls.current[stack.length - 1] ?? 0) : 0;
    window.scrollTo({ top: y });
    scrolls.current.length = stack.length;
  }, [stack]);

  const openMenu = useCallback((item: Item, x: number, y: number) => setMenu({ item, x, y }), []);
  const closeMenu = useCallback(() => setMenu(null), []);
  const notify = useCallback((msg: string, kind: 'info' | 'error' = 'info') => setToast({ msg, kind }), []);
  const nameItem = useCallback((id: string, name: string) => setNames((n) => (n[id] === name ? n : { ...n, [id]: name })), []);

  // Window title follows the screen: "Inception · Marquee".
  useEffect(() => {
    const r = stack[stack.length - 1];
    const t =
      r.name === 'library' || r.name === 'person'
        ? r.title
        : r.name === 'detail'
          ? names[r.id]
          : r.name === 'search'
            ? 'Search'
            : r.name === 'favorites'
              ? 'Favorites'
              : r.name === 'settings'
                ? 'Settings'
                : undefined;
    document.title = t ? `${t} · Marquee` : 'Marquee';
  }, [stack, names]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA' || el?.tagName === 'SELECT' || el?.isContentEditable;
      // Ctrl+F (Cmd+F on Mac) opens Search from anywhere.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (!session) return;
        go({ name: 'search' });
        return;
      }
      // Ctrl+, (Cmd+, on Mac) opens Settings, as in most desktop apps.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === ',') {
        e.preventDefault();
        if (session) go({ name: 'settings' });
        return;
      }
      // Esc in a field with text clears the field first; only an empty field (or no field) goes back.
      if (e.key === 'Escape' && (el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA') && (el as HTMLInputElement).value) return;
      if ((e.key === 'Escape' || (e.key === 'Backspace' && !typing)) && stack.length > 1) back();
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
  }, [back, go, session, stack.length]);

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
    <Ctx.Provider value={{ jf, route, go, back, play, refreshKey, views, signOut, notify, nameItem, openMenu }}>
      <Nav canGoBack={stack.length > 1} />
      {/* The last few screens stay mounted (hidden), so going back keeps their list, filters and scroll. */}
      {stack.map((r, i) =>
        i < stack.length - KEEP_ALIVE ? null : (
          <main key={i + ':' + JSON.stringify(r)} className="screen" hidden={i !== stack.length - 1}>
            {r.name === 'home' && <Home />}
            {r.name === 'library' && <Library {...r} />}
            {r.name === 'detail' && <Detail id={r.id} seasonId={r.seasonId} />}
            {r.name === 'person' && <Person id={r.id} title={r.title} />}
            {r.name === 'search' && <Search />}
            {r.name === 'favorites' && <Favorites />}
            {r.name === 'settings' && <Settings />}
          </main>
        ),
      )}
      {toast && (
        <div className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          {toast.msg}
        </div>
      )}
      <UpdateBanner />
      {menu && <ItemMenu at={menu} onClose={closeMenu} onChanged={() => setRefreshKey((k) => k + 1)} />}
    </Ctx.Provider>
  );
}
