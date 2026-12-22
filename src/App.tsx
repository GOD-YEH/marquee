// The app around the screens: starting up, signing in and out, the header, and the screens open one on
// top of another (src/navigation.ts).
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Jellyfin, setDeviceId, TICKS_PER_SECOND, type Item, type Session } from './api/jellyfin';
import { previewOf } from '../electron/playerInfo';
import { moveFocus } from './arrows';
import { Ctx, Now, Opened, Shown, type AppCtx, type PlayOptions, type Route, type Views } from './ctx';
import Nav from './components/Nav';
import UpdateBanner from './components/UpdateBanner';
import ItemMenu, { type MenuAt } from './components/ItemMenu';
import { MENU_LEAVE_MS } from './components/Menu';
import ErrorBoundary from './components/ErrorBoundary';
import TabBar from './components/TabBar';
import { SUPPORTED_LIBS } from './components/LibraryTiles';
import Login, { type Relogin } from './screens/Login';
import Home from './screens/Home';
import Library from './screens/Library';
import Detail from './screens/Detail';
import Search, { focusSearch } from './screens/Search';
import Favorites from './screens/Favorites';
import Libraries from './screens/Libraries';
import Person from './screens/Person';
import Settings from './screens/Settings';
import Downloads from './screens/Downloads';
import { refreshDownloads } from './downloads';
import { clearSearches } from './recent';
import { clearKept, keep, recall } from './kept';
import { useExit, useHeld } from './motion';
import { routeKey, useNavigation } from './navigation';
import { IS_MAC_APP, IS_WEB } from './platform';
import { loadSettings } from './settings';
import { forget, refreshTitles } from './titles';
import Toast, { clearToast, notify } from './toast';
import { transition } from './transition';
import { replaceStack } from './web/routes';
import './motion.css';
import './styles.css';

/** How many screens stay in the page behind the current one. */
const KEEP_ALIVE = 5;
/** How long starting a video may take to look up (a show's next episode) before we say so. */
const SLOW_START_MS = 400;
/** What the start-up screen says once the saved sign-in is taking its time: macOS is asking about the keychain. */
const KEYCHAIN_MS = 2500;
/** After this long away from the app, what's on the server is worth asking about again. */
const STALE_MS = 10 * 60_000;

export default function App() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  /** Who was signed in, so the sign-in screen can start from there. */
  const [relogin, setRelogin] = useState<Relogin | null>(null);
  const signedIn = useRef<Session | null>(null);

  /** Into the app, or out of it to sign-in: one fades into the other. */
  const enter = useCallback((s: Session | null, again: Relogin | null = null) => {
    signedIn.current = s;
    transition('tab', () =>
      flushSync(() => {
        setRelogin(again);
        setSession(s);
      }),
    );
  }, []);

  // Open straight into the app with the saved sign-in. Whether the server still accepts it shows with
  // the first thing any screen asks for: a refusal goes to sign-in (expired), no answer shows an error there.
  useEffect(() => {
    (async () => {
      setDeviceId((await loadSettings()).deviceId);
      const s = await window.marquee.session.get();
      signedIn.current = s;
      setSession(s);
      setBooting(false);
    })();
  }, []);

  const signOut = useCallback(() => {
    const s = signedIn.current;
    void window.marquee.session.set(null);
    clearKept();
    clearSearches();
    forget();
    if (IS_WEB) replaceStack([{ name: 'home' }]);
    enter(null, s && { server: s.server, serverName: s.serverName, userName: '', expired: false });
  }, [enter]);

  // The server rejected the saved token (expired, revoked, password changed):
  // go back to sign-in instead of leaving every screen showing errors.
  const expired = useCallback(() => {
    const s = signedIn.current;
    if (!s) return; // several requests can fail at once; handle the first
    void window.marquee.session.set(null);
    void window.marquee.player.stop();
    clearToast();
    enter(null, { server: s.server, serverName: s.serverName, userName: s.userName, expired: true });
  }, [enter]);

  const signIn = useCallback(
    (s: Session) => {
      forget();
      // Signed back in after the server ended the session: on the web that's the page you were on.
      if (IS_WEB && relogin && relogin.userName !== s.userName) replaceStack([{ name: 'home' }]);
      enter(s);
      // Saving can wait on the system (the Mac's keychain asks first), so the app opens meanwhile.
      void window.marquee.session.set(s).then((saved) => {
        if (!saved) notify("Couldn't save your sign-in on this computer. You'll need to sign in again next time.", 'error');
      });
    },
    [enter, relogin],
  );

  return (
    <>
      {booting ? (
        <Starting />
      ) : session ? (
        <SignedIn key={`${session.server} ${session.userId}`} session={session} onSignOut={signOut} onExpired={expired} />
      ) : (
        <Login relogin={relogin} onLogin={signIn} />
      )}
      <Toast />
    </>
  );
}

/** The window while the saved sign-in is read. That's quick, unless macOS asks about the keychain first. */
function Starting() {
  const slow = useHeld(true, 300);
  const asking = useHeld(true, KEYCHAIN_MS) && IS_MAC_APP;
  return (
    <div className="boot">
      {slow && (
        <div className="boot-wait" role="status">
          <div className="spinner" aria-label="Loading" />
          {asking && <p className="muted">Waiting for macOS to unlock your saved sign-in. If it asks about the keychain, choose Always Allow.</p>}
        </div>
      )}
    </div>
  );
}

/**
 * The libraries, for the header, Home and Libraries. Those of last time show at once. While the server
 * can't be reached it's asked again by itself (after 5 s, doubling to a minute), and `onBack` runs once
 * it answers, so everything recovers without a restart.
 */
function useViews(jf: Jellyfin, onBack: () => void): Views {
  const [state, setState] = useState<Omit<Views, 'reload'>>(() => {
    const items = recall(jf.s, 'views');
    return { items: items ?? [], status: items ? 'ready' : 'loading' };
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    let timer = 0;
    let delay = 5000;
    let failed = false;
    const load = () =>
      jf.views().then(
        (r) => {
          if (!alive) return;
          const items = r.Items.filter((v) => SUPPORTED_LIBS.has(v.CollectionType));
          keep(jf.s, 'views', items);
          setState({ items, status: 'ready' });
          if (failed) onBack();
        },
        (e) => {
          if (!alive) return;
          failed = true;
          setState((s) => (s.items.length ? s : { items: [], status: 'error', error: e?.message || String(e) }));
          timer = window.setTimeout(load, delay);
          delay = Math.min(delay * 2, 60_000);
        },
      );
    void load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [jf, attempt, onBack]);
  const reload = useCallback(() => {
    setState((s) => (s.status === 'error' ? { items: [], status: 'loading' } : s));
    setAttempt((n) => n + 1);
  }, []);
  return useMemo(() => ({ ...state, reload }), [state, reload]);
}

function SignedIn({ session, onSignOut, onExpired }: { session: Session; onSignOut: () => void; onExpired: () => void }) {
  const jf = useMemo(() => new Jellyfin(session, onExpired), [session, onExpired]);
  const { stack, go, back, place, fill } = useNavigation();
  const [refreshKey, setRefreshKey] = useState(0);
  const changed = useCallback(() => setRefreshKey((k) => k + 1), []);
  const views = useViews(jf, changed);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const openMenu = useCallback((item: Item, x: number, y: number) => setMenu({ item, x, y }), []);
  const closeMenu = useCallback(() => setMenu(null), []);
  const menuShown = useExit(menu, MENU_LEAVE_MS);

  // A library opened from a link has only an id; its name and kind come with the libraries.
  useEffect(() => {
    fill((r) => {
      const v = r.name === 'library' && !r.title && views.items.find((x) => x.Id === r.id);
      return v ? { ...r, title: v.Name, collectionType: v.CollectionType } : r;
    });
  }, [views.items, fill]);

  // After playing, and after a while away, what depends on it is asked for again.
  useEffect(() => {
    const played = new Set<string>();
    return window.marquee.player.onEvent((e) => {
      if (e.type === 'started') played.add(e.itemId);
      if (e.type === 'error') notify(e.message, 'error');
      if (e.type !== 'ended') return;
      void refreshTitles(jf, [...played]).catch(() => undefined);
      played.clear();
      changed();
    });
  }, [jf, changed]);
  const reloadViews = views.reload;
  useEffect(() => {
    let seen = Date.now();
    const onShow = () => {
      if (document.hidden) return void (seen = Date.now());
      if (Date.now() - seen > STALE_MS) {
        changed();
        reloadViews();
      }
      seen = Date.now();
    };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    window.addEventListener('online', reloadViews);
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
      window.removeEventListener('online', reloadViews);
    };
  }, [changed, reloadViews]);

  // Downloads (desktop): the signed-in person's list, and where downloaded titles were watched without
  // a connection sent to the server once it answers (at sign-in, after playing, when the network is back).
  useEffect(() => {
    const dl = window.marquee.downloads;
    if (!dl) return;
    refreshDownloads();
    const sync = () => dl.sync().then((moved) => moved && changed());
    void sync();
    const off = window.marquee.player.onEvent((e) => {
      if (e.type === 'ended') void sync();
    });
    window.addEventListener('online', sync);
    return () => {
      off();
      window.removeEventListener('online', sync);
    };
  }, [jf, changed]);

  const find = useCallback(() => {
    place({ name: 'search' });
    focusSearch();
  }, [place]);

  // The Mac's menu bar: Settings…, Find, Back and the places.
  useEffect(
    () =>
      window.marquee.onCommand((cmd) => {
        if (document.documentElement.classList.contains('player-open')) return;
        if (cmd === 'back') back();
        else if (cmd === 'search') find();
        else place({ name: cmd });
      }),
    [place, back, find],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The in-page player (web, Mac app) sits on top of the app and handles its own keys.
      if (e.defaultPrevented || document.documentElement.classList.contains('player-open')) return;
      const el = e.target as HTMLElement;
      const field = el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA';
      const typing = field || el?.tagName === 'SELECT' || el?.isContentEditable;
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
      // Ctrl+F (Cmd+F on Mac) opens Search from anywhere, and Ctrl+, Settings, as in most desktop apps.
      if (mod && e.key.toLowerCase() === 'f') find();
      else if (mod && e.key === ',') place({ name: 'settings' });
      // Esc in a field with text clears the field first; only an empty field (or no field) goes back.
      else if (e.key === 'Escape' && !(field && (el as HTMLInputElement).value)) back();
      else if (e.key === 'Backspace' && !typing) back();
      // In a browser these already go back by themselves; handling them too would go back twice.
      else if (!IS_WEB && (e.key === 'BrowserBack' || (e.altKey && e.key === 'ArrowLeft'))) back();
      else if (typing || !moveFocus(e)) return;
      e.preventDefault();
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
  }, [back, place, find]);

  const play = useCallback(
    async (item: Item, opts: PlayOptions = {}) => {
      // The player opens at once; only finding a show's next episode comes before it.
      const slow = window.setTimeout(() => notify(`Starting ${item.Name}…`), SLOW_START_MS);
      try {
        const group = item.Type === 'Series' || item.Type === 'Season';
        const target = !group ? item : await (item.Type === 'Series' ? jf.nextEpisode(item.Id) : jf.nextInSeason(item));
        if (!target) throw new Error(`${item.Name} has no episodes yet.`);
        window.clearTimeout(slow);
        clearToast();
        const pos = target.UserData?.PlaybackPositionTicks || 0;
        const r = await window.marquee.player.play({
          session,
          itemId: target.Id,
          // What the player shows until the video does: the title page's own picture, which is usually here.
          preview: { ...previewOf(session.server, target), backdrop: jf.backdrop(target)?.src },
          // Track and version choices only apply to the exact title they were made for.
          ...(!group && { mediaSourceId: opts.mediaSourceId, audioIndex: opts.audioIndex, subtitleIndex: opts.subtitleIndex, remember: opts.remember }),
          startTicks: !opts.fromStart && pos > 30 * TICKS_PER_SECOND ? pos : undefined,
        });
        if (!r.ok && r.status === 401) onExpired();
        else if (!r.ok && r.error) notify(r.error, 'error');
      } catch (e: any) {
        if (e?.status !== 401) notify(e?.message || String(e), 'error');
      } finally {
        window.clearTimeout(slow);
      }
    },
    [jf, session, onExpired],
  );

  const signOut = useCallback(() => {
    // The server is told in the background, so a slow or unreachable server can't hold up signing out.
    void jf.logout();
    onSignOut();
  }, [jf, onSignOut]);

  const app = useMemo<AppCtx>(() => ({ jf, go, back, place, play, signOut, openMenu, changed }), [jf, go, back, place, play, signOut, openMenu, changed]);
  const now = useMemo(() => ({ views, refreshKey }), [views, refreshKey]);

  return (
    <Ctx.Provider value={app}>
      <Now.Provider value={now}>
        <Nav stack={stack} />
        {/* The last few screens stay in the page, hidden, so going back keeps their lists, filters and place. */}
        {stack.map((r, i) => (i < stack.length - KEEP_ALIVE ? null : <Screen key={`${i}:${routeKey(r)}`} route={r} top={i === stack.length - 1} />))}
        <TabBar stack={stack} />
        <UpdateBanner />
        {menuShown.shown && <ItemMenu key={menuKey(menuShown.shown)} at={menuShown.shown} leaving={menuShown.leaving} onClose={closeMenu} />}
      </Now.Provider>
    </Ctx.Provider>
  );
}

/** Another title's menu, or the same one at another point, is a new menu. */
const menuKey = (m: MenuAt) => `${m.item.Id} ${m.x} ${m.y}`;

const Screen = memo(function Screen({ route: r, top }: { route: Route; top: boolean }) {
  const [opened] = useState(() => performance.now());
  // What comes in as the screen opens doesn't do so again every time it's shown.
  const fresh = useRef(true);
  if (!top) fresh.current = false;
  return (
    <main className={fresh.current ? 'screen fresh' : 'screen'} hidden={!top} tabIndex={-1}>
      <Opened.Provider value={opened}>
        <Shown.Provider value={top}>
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
        </Shown.Provider>
      </Opened.Provider>
    </main>
  );
});
