import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Jellyfin, setDeviceId, TICKS_PER_SECOND, type Item, type Session } from './api/jellyfin';
import { previewOf } from '../electron/playerInfo';
import { Ctx, type PlayOptions, type Route } from './ctx';
import Nav from './components/Nav';
import UpdateBanner from './components/UpdateBanner';
import ItemMenu, { type MenuAt } from './components/ItemMenu';
import ErrorBoundary from './components/ErrorBoundary';
import Login, { type Relogin } from './screens/Login';
import Home from './screens/Home';
import Library from './screens/Library';
import Detail from './screens/Detail';
import Search from './screens/Search';
import Favorites from './screens/Favorites';
import Libraries from './screens/Libraries';
import TabBar, { tabOf } from './components/TabBar';
import Person from './screens/Person';
import Settings from './screens/Settings';
import Downloads from './screens/Downloads';
import { refreshDownloads } from './downloads';
import { IS_MAC_APP, IS_WEB } from './platform';
import { initialStack, pushStack, replaceStack } from './web/routes';
import './motion.css';
import './styles.css';

/** How many screens stay mounted behind the current one. */
const KEEP_ALIVE = 5;
/** How long starting a video may take to look up (a show's next episode) before we say so. */
const SLOW_START_MS = 400;
/** What the start-up screen says once the saved sign-in is taking its time: macOS is asking about the keychain. */
const KEYCHAIN_MS = 2500;

export default function App() {
  const [booting, setBooting] = useState(true);
  const [waiting, setWaiting] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  // On the web the address bar says which screen to open (a link, a reload); the desktop app starts at Home.
  const [stack, setStack] = useState<Route[]>(() => (IS_WEB ? initialStack() : [{ name: 'home' }]));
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
  /**
   * How the screen on top arrives (STANDARDS §2.6): sliding in from the side as you go deeper or
   * back, or only fading in when you change tab, since tabs are side by side rather than in a line.
   */
  const motion = useRef<'in' | 'back' | 'tab'>('in');
  const moving = (from: Route[], to: Route[], back: boolean) => {
    wentBack.current = back;
    motion.current = tabOf(from) !== tabOf(to) ? 'tab' : back ? 'back' : 'in';
  };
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
    if (IS_WEB) replaceStack([{ name: 'home' }]);
    setToast(null);
  }, []);

  const jf = useMemo(() => (session ? new Jellyfin(session, expire) : null), [session, expire]);
  const route = stack[stack.length - 1];

  // Open straight into the app with the saved sign-in. Whether the server still accepts it shows with
  // the first thing any screen asks for: a refusal goes to sign-in (expire), no answer shows an error there.
  useEffect(() => {
    const slow = window.setTimeout(() => setWaiting(true), KEYCHAIN_MS);
    (async () => {
      const settings = await window.marquee.settings.get();
      setDeviceId(settings.deviceId);
      setSession(await window.marquee.session.get());
      window.clearTimeout(slow);
      setBooting(false);
    })();
    return () => window.clearTimeout(slow);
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

  // Downloads (desktop): the signed-in person's list, and where downloaded titles were watched without
  // a connection sent to the server once it answers (at sign-in, after playing, when the network is back).
  useEffect(() => {
    const dl = window.marquee.downloads;
    if (!jf || !dl) return;
    refreshDownloads();
    const sync = () => dl.sync().then((moved) => moved && setRefreshKey((k) => k + 1));
    void sync();
    const off = window.marquee.player.onEvent((e) => {
      if (e.type === 'ended') void sync();
    });
    window.addEventListener('online', sync);
    return () => {
      off();
      window.removeEventListener('online', sync);
    };
  }, [jf]);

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
    const next = r.name === 'home' ? [r] : [...s, r];
    moving(s, next, false);
    if (IS_WEB) pushStack(next);
    setStack(next);
  }, []);
  // The phone's tab bar: a place opens over Home, so Back returns Home. The tab you're in goes back
  // to its first screen, or scrolls that to the top once there.
  const tab = useCallback((r: Route) => {
    const s = stackRef.current;
    if (tabOf(s) === r.name) {
      const top = r.name === 'home' ? 0 : s.map((x) => x.name).lastIndexOf(r.name);
      if (top === s.length - 1) window.scrollTo({ top: 0, behavior: 'smooth' });
      else if (IS_WEB) history.go(top - (s.length - 1));
      else {
        moving(s, s.slice(0, top + 1), true);
        setStack(s.slice(0, top + 1));
      }
      return;
    }
    scrolls.current[s.length - 1] = window.scrollY;
    const next: Route[] = r.name === 'home' ? [r] : [{ name: 'home' }, r];
    moving(s, next, false);
    if (IS_WEB) pushStack(next);
    setStack(next);
  }, []);
  const back = useCallback(() => {
    // On the web, back is the browser's back: the popstate handler below restores the stack.
    if (IS_WEB) {
      if (stackRef.current.length > 1) history.back();
      return;
    }
    const s = stackRef.current;
    if (s.length < 2) return;
    moving(s, s.slice(0, -1), true);
    setStack(s.slice(0, -1));
  }, []);

  // Web: the browser's back and forward buttons (and Esc, via back()) move through the saved stacks.
  useEffect(() => {
    if (!IS_WEB) return;
    history.scrollRestoration = 'manual';
    if (!history.state?.stack) replaceStack(stackRef.current);
    const onPop = (e: PopStateEvent) => {
      const next: Route[] | undefined = e.state?.stack;
      if (!Array.isArray(next) || !next.length) return;
      const cur = stackRef.current;
      if (next.length > cur.length) scrolls.current[cur.length - 1] = window.scrollY;
      moving(cur, next, next.length < cur.length);
      setStack(next);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // A library or person opened from a link has only an id; fill in its name once the libraries load.
  useEffect(() => {
    if (!IS_WEB || !views.length) return;
    setStack((s) => {
      let changed = false;
      const next = s.map((r) => {
        if (r.name !== 'library' || r.title) return r;
        const v = views.find((x) => x.Id === r.id);
        if (!v) return r;
        changed = true;
        return { ...r, title: v.Name, collectionType: v.CollectionType };
      });
      if (!changed) return s;
      replaceStack(next);
      return next;
    });
  }, [views]);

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
        ? r.title || names[r.id]
        : r.name === 'detail'
          ? names[r.id]
          : r.name === 'search'
            ? 'Search'
            : r.name === 'favorites'
              ? 'Favorites'
              : r.name === 'libraries'
                ? 'Libraries'
              : r.name === 'settings'
                ? 'Settings'
                : r.name === 'downloads'
                  ? 'Downloads'
                  : undefined;
    document.title = t ? `${t} · Marquee` : 'Marquee';
  }, [stack, names]);

  // The Mac's menu bar: Settings…, Find, Back and the places.
  useEffect(() => {
    if (!session) return;
    return window.marquee.onCommand((cmd) => {
      if (document.documentElement.classList.contains('player-open')) return;
      if (cmd === 'back') back();
      else go({ name: cmd });
    });
  }, [session, go, back]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The in-page player (web, Mac app) sits on top of the app and handles its own keys.
      if (document.documentElement.classList.contains('player-open')) return;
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
      // In a browser these already go back by themselves; handling them too would go back twice.
      if (!IS_WEB && (e.key === 'BrowserBack' || (e.altKey && e.key === 'ArrowLeft'))) back();
    };
    const onMouse = (e: MouseEvent) => {
      if (!IS_WEB && e.button === 3) back();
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
      // The player opens at once; only finding a show's next episode comes before it.
      const slow = window.setTimeout(() => setToast({ msg: `Starting ${item.Name}…`, kind: 'info' }), SLOW_START_MS);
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
        window.clearTimeout(slow);
        setToast(null);
        const pos = target.UserData?.PlaybackPositionTicks || 0;
        const r = await window.marquee.player.play({
          session,
          itemId: target.Id,
          // What the player shows until the video does.
          preview: previewOf(session.server, target),
          // Track/version choices only apply to the exact item they were made for.
          mediaSourceId: target === item ? opts.mediaSourceId : undefined,
          audioIndex: target === item ? opts.audioIndex : undefined,
          subtitleIndex: target === item ? opts.subtitleIndex : undefined,
          remember: target === item ? opts.remember : undefined,
          startTicks: !opts.fromStart && pos > 30 * TICKS_PER_SECOND ? pos : undefined,
        });
        if (!r.ok && r.status === 401) expire();
        else if (!r.ok && r.error) setToast({ msg: r.error, kind: 'error' });
      } catch (e: any) {
        if (e?.status !== 401) setToast({ msg: e?.message || String(e), kind: 'error' });
      } finally {
        window.clearTimeout(slow);
      }
    },
    [jf, session, expire],
  );

  const signOut = useCallback(() => {
    // The server is told in the background, so a slow or unreachable server can't hold up signing out.
    void jf?.logout();
    void window.marquee.session.set(null);
    setRelogin(null);
    setSession(null);
    setStack([{ name: 'home' }]);
    if (IS_WEB) replaceStack([{ name: 'home' }]);
  }, [jf]);

  if (booting)
    return (
      <div className="boot">
        <div className="boot-wait" role="status">
          <div className="spinner" aria-label="Loading" />
          {waiting && IS_MAC_APP && (
            <p className="muted">Waiting for macOS to unlock your saved sign-in. If it asks about the keychain, choose Always Allow.</p>
          )}
        </div>
      </div>
    );

  if (!session || !jf)
    return (
      <Login
        relogin={relogin}
        onLogin={async (s) => {
          setRelogin(null);
          setSession(s);
          // Saving can wait on the system (the Mac's keychain asks first), so the app opens meanwhile.
          void window.marquee.session.set(s).then((saved) => {
            if (!saved) setToast({ msg: "Couldn't save your sign-in on this computer. You'll need to sign in again next time.", kind: 'error' });
          });
        }}
      />
    );

  return (
    <Ctx.Provider value={{ jf, route, go, back, tab, play, refreshKey, views, signOut, notify, nameItem, openMenu }}>
      <Nav canGoBack={stack.length > 1} />
      {/* The last few screens stay mounted (hidden), so going back keeps their list, filters and scroll. */}
      {stack.map((r, i) =>
        i < stack.length - KEEP_ALIVE ? null : (
          <main key={i + ':' + JSON.stringify(r)} className={motion.current === 'in' ? 'screen' : `screen nav-${motion.current}`} hidden={i !== stack.length - 1}>
            <ErrorBoundary title="This screen couldn't be shown." className="page">
              {r.name === 'home' && <Home />}
              {r.name === 'library' && <Library {...r} />}
              {r.name === 'detail' && <Detail id={r.id} seasonId={r.seasonId} />}
              {r.name === 'person' && <Person id={r.id} title={r.title} />}
              {r.name === 'search' && <Search />}
              {r.name === 'favorites' && <Favorites />}
              {r.name === 'libraries' && <Libraries />}
              {r.name === 'settings' && <Settings />}
              {r.name === 'downloads' && <Downloads />}
            </ErrorBoundary>
          </main>
        ),
      )}
      {toast && (
        <div className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          {toast.msg}
        </div>
      )}
      <TabBar current={tabOf(stack)} />
      <UpdateBanner />
      {menu && <ItemMenu at={menu} onClose={closeMenu} onChanged={() => setRefreshKey((k) => k + 1)} />}
    </Ctx.Provider>
  );
}
