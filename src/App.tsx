// The app around the screens: starting up, signing in and out, the header, and the screens open one on
// top of another (src/navigation.ts).
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Jellyfin, setDeviceId, type Item, type Session } from './api/jellyfin';
import { moveFocus } from './arrows';
import { Ctx, Now, Opened, Shown, type AppCtx, type MenuFrom, type Route, type Views } from './ctx';
import Nav from './components/Nav';
import UpdateBanner from './components/UpdateBanner';
import ItemMenu, { type MenuAt } from './components/ItemMenu';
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
import { followDownloads } from './downloads';
import { clearSearches } from './recent';
import { clearKept, keep, recall } from './kept';
import { useExit, useHeld } from './motion';
import { isTab, routeKey, useNavigation } from './navigation';
import { IS_MAC_APP, IS_WEB } from './platform';
import { firstPage } from './pictures';
import { usePlay } from './play';
import { isAway, onReach } from './reach';
import { scrollBar } from './scrollbars';
import { loadSettings } from './settings';
import { forget, refreshTitles } from './titles';
import Toast, { clearToast, notify } from './toast';
import { transition } from './transition';
import { replaceStack } from './web/routes';
import './shared.css';
import './motion.css';
import './styles.css';

scrollBar(document.documentElement, document.body);

/** How many screens stay in the page behind the current one. */
const KEEP_ALIVE = 5;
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
    void Promise.all([loadSettings(), window.marquee.session.get()]).then(([{ deviceId }, s]) => {
      setDeviceId(deviceId);
      signedIn.current = s;
      setSession(s);
      setBooting(false);
    });
  }, []);
  // The app's window waits for this.
  useEffect(() => {
    if (!booting) void firstPage().then(window.marquee.drawn);
  }, [booting]);

  const signOut = useCallback(() => {
    const s = signedIn.current;
    void window.marquee.session.set(null);
    clearToast();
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
        if (!saved) notify('Couldn’t save your sign-in on this computer. You’ll need to sign in again next time.', 'error');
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

/** A server that can't be reached is asked again after a quarter of the time it has been away, but no sooner or later than this. */
const ASK_MS = 5_000;
const ASK_LONGEST_MS = 30_000;
/** One that drops out again within this long of coming back is given longer each time, up to as long again. */
const SHAKY_MS = 5 * 60_000;
/** A picture that didn't come is a reason to ask, though not more often than this. */
const DOUBT_MS = 10_000;

const clamp = (n: number, least: number, most: number) => Math.min(Math.max(n, least), most);

/**
 * The libraries, for the header, Home and Libraries. Those of last time show at once. They're also how
 * the server is asked whether it's there: while it can't be reached (src/reach.ts), again and again for
 * as long as Marquee is on screen, and `onBack` runs once it answers, so everything recovers by itself.
 */
function useViews(jf: Jellyfin, onBack: () => void): Views {
  const [state, setState] = useState<Omit<Views, 'reload'>>(() => {
    const items = recall(jf.s, 'views');
    return { items: items ?? [], status: items ? 'ready' : 'loading' };
  });
  const askNow = useRef<() => void>(() => undefined);
  useEffect(() => {
    let alive = true;
    let timer = 0;
    /** Goes up with each question, so an answer to an old one doesn't count. */
    let round = 0;
    let asking = false;
    /** Something couldn't be loaded, and waits for the server. */
    let missed = false;
    let goneAt = 0;
    let askedAt = 0;
    let backAt = -Infinity;
    let rest = 0;

    const ask = () => {
      window.clearTimeout(timer);
      asking = true;
      askedAt = performance.now();
      const mine = ++round;
      jf.views().then(
        (r) => {
          if (!alive || mine !== round) return;
          asking = false;
          const items = r.Items.filter((v) => SUPPORTED_LIBS.has(v.CollectionType));
          keep(jf.s, 'views', items);
          setState((s) => (s.status === 'ready' && JSON.stringify(s.items) === JSON.stringify(items) ? s : { items, status: 'ready' }));
          if (!missed) return;
          missed = false;
          backAt = performance.now();
          onBack();
        },
        (e) => {
          if (!alive || mine !== round) return;
          asking = false;
          if (!missed) goneAt = askedAt;
          missed = true;
          setState((s) => (s.items.length ? s : { items: [], status: 'error', error: e?.message || String(e) }));
          askIn(clamp((performance.now() - goneAt) / 4, ASK_MS, ASK_LONGEST_MS));
        },
      );
    };
    /** Out of sight, it can wait until Marquee is looked at again. */
    const askIfSeen = () => {
      if (!document.hidden) ask();
    };
    const onShow = () => {
      if (missed && !asking) askIfSeen();
    };

    askNow.current = ask;
    ask();
    const askIn = (ms: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(askIfSeen, ms);
    };
    const off = onReach((news) => {
      if (news === 'away') {
        if (missed) return;
        missed = true;
        goneAt = performance.now();
        rest = goneAt - backAt < SHAKY_MS ? clamp(rest * 2, ASK_MS, SHAKY_MS) : 0;
        // If it's being asked already, the answer to that will tell.
        if (!asking) askIn(rest);
      } else if (asking) return;
      else if (news === 'back') {
        if (missed) ask();
      } else if (!missed) askIn(Math.max(0, askedAt + DOUBT_MS - performance.now()));
    });
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('online', ask);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      off();
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('online', ask);
    };
  }, [jf, onBack]);
  const reload = useCallback(() => {
    setState((s) => (s.status === 'error' ? { items: [], status: 'loading' } : s));
    askNow.current();
  }, []);
  return useMemo(() => ({ ...state, reload }), [state, reload]);
}

function SignedIn({ session, onSignOut, onExpired }: { session: Session; onSignOut: () => void; onExpired: () => void }) {
  const jf = useMemo(() => new Jellyfin(session, onExpired), [session, onExpired]);
  const { stack, go, back, place: goTo, fill } = useNavigation();
  const [refreshKey, setRefreshKey] = useState(0);
  const changed = useCallback(() => {
    jf.changed();
    setRefreshKey((k) => k + 1);
  }, [jf]);
  const views = useViews(jf, changed);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const openMenu = useCallback((item: Item, x: number, y: number, from?: MenuFrom) => setMenu({ ...from, item, x, y }), []);
  const closeMenu = useCallback(() => setMenu(null), []);
  const menuShown = useExit(menu, '--t-fast');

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
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
    };
  }, [changed, reloadViews]);

  // Downloads (desktop): the signed-in person's list, and where downloaded titles were watched without
  // a connection sent to the server once it answers (at sign-in, after playing, when the network is back).
  useEffect(() => followDownloads(changed), [jf, changed]);

  // The page asked for again: with the keys for it, or by choosing the place you're in once at its top.
  const [asked, setAsked] = useState(0);
  const [reloading, setReloading] = useState(false);
  const busy = useRef(false);
  const top = useRef(stack);
  top.current = stack;
  const reload = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setReloading(true);
    setAsked((n) => n + 1);
    changed();
    reloadViews();
    await answered(jf);
    busy.current = false;
    setReloading(false);
    // Home says so itself.
    if (isAway() && top.current[top.current.length - 1].name !== 'home') notify('Couldn’t reach your server', 'error');
  }, [jf, changed, reloadViews]);
  const place = useCallback(
    (r: Route) => {
      if (goTo(r) === 'here' && r.name !== 'settings' && r.name !== 'downloads') void reload();
    },
    [goTo, reload],
  );

  const find = useCallback(() => {
    goTo({ name: 'search' });
    focusSearch();
  }, [goTo]);

  // The Mac's menu bar: Settings…, Find, Back and the places.
  useEffect(
    () =>
      window.marquee.onCommand((cmd) => {
        if (document.documentElement.classList.contains('player-open')) return;
        if (cmd === 'back') back();
        else if (cmd === 'search') find();
        else if (cmd === 'reload') void reload();
        else place({ name: cmd });
      }),
    [place, back, find, reload],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The in-page player (web, Mac app) sits on top of the app and handles its own keys.
      if (e.defaultPrevented || document.documentElement.classList.contains('player-open')) return;
      const el = e.target as HTMLElement;
      const field = el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA';
      const typing = field || el?.isContentEditable;
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
      // Ctrl+F (Cmd+F on Mac) opens Search from anywhere, and Ctrl+, Settings, as in most desktop apps.
      if (mod && e.key.toLowerCase() === 'f') find();
      else if (mod && e.key === ',') place({ name: 'settings' });
      // A browser has its own. Held down it's still one reload.
      else if (!IS_WEB && ((mod && !e.shiftKey && e.key.toLowerCase() === 'r') || e.key === 'F5')) e.repeat || void reload();
      // Esc in a field with text clears the field first; only an empty field (or no field) goes back.
      // Still held down: it has done its part, by closing the player or clearing the field for example.
      else if (e.key === 'Escape' && !(field && (el as HTMLInputElement).value)) e.repeat || back();
      else if (e.key === 'Backspace' && !typing) e.repeat || back();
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

  const { play, ready } = usePlay(jf, session, onExpired);

  const signOut = useCallback(() => {
    // The server is told in the background, so a slow or unreachable server can't hold up signing out.
    void jf.logout();
    onSignOut();
  }, [jf, onSignOut]);

  const app = useMemo<AppCtx>(() => ({ jf, go, back, place, play, ready, signOut, openMenu, changed }), [jf, go, back, place, play, ready, signOut, openMenu, changed]);
  const now = useMemo(() => ({ views, refreshKey, asked }), [views, refreshKey, asked]);

  return (
    <Ctx.Provider value={app}>
      <Now.Provider value={now}>
        <Nav stack={stack} />
        {/* The last few screens stay in the page, hidden, so going back keeps their lists, filters and place. */}
        {stack.map((r, i) => (i < stack.length - KEEP_ALIVE ? null : <Screen key={`${i}:${routeKey(r)}`} route={r} top={i === stack.length - 1} />))}
        <TabBar stack={stack} />
        <UpdateBanner quiet={stack[stack.length - 1].name === 'settings'} />
        <Reloading on={reloading} />
        {menuShown.shown && <ItemMenu key={menuKey(menuShown.shown)} at={menuShown.shown} leaving={menuShown.leaving} onClose={closeMenu} />}
      </Now.Provider>
    </Ctx.Provider>
  );
}

/** Shown for at least this long, so it doesn't only flicker. */
const RELOAD_MS = 500;
/** By then it's no longer a reload but a server that's slow or away, and the page says that itself. */
const RELOAD_MOST_MS = 10_000;

/** Waits until all that was asked for has come. One answer often leads to the next question, so it has to stay quiet for a moment. */
async function answered(jf: Jellyfin) {
  const start = performance.now();
  for (let quiet = 0; quiet < 2 && performance.now() - start < RELOAD_MOST_MS; ) {
    await new Promise((r) => window.setTimeout(r, 80));
    quiet = jf.waiting || performance.now() - start < RELOAD_MS ? 0 : quiet + 1;
  }
}

/** The page is being asked for again: a small ring under the header, gone once it's all here. */
function Reloading({ on }: { on: boolean }) {
  const { shown, leaving } = useExit(on || null, '--t-fast');
  return (
    <div role="status" aria-label={on ? 'Reloading' : ''}>
      {shown && (
        <div className={`reloading glassy ${leaving ? 'leaving' : ''}`}>
          <div className="spinner small" />
        </div>
      )}
    </div>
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
    <main className={fresh.current ? 'screen fresh' : 'screen'} data-tab={(isTab(r) && r.name !== 'home') || undefined} hidden={!top} tabIndex={-1}>
      <Opened.Provider value={opened}>
        <Shown.Provider value={top}>
          <ErrorBoundary title="This screen couldn’t be shown" className="page">
            {r.name === 'home' && <Home />}
            {r.name === 'library' && <Library {...r} />}
            {r.name === 'detail' && <Detail id={r.id} seasonId={r.seasonId} />}
            {r.name === 'person' && <Person id={r.id} title={r.title} />}
            {r.name === 'search' && <Search />}
            {r.name === 'favorites' && <Favorites />}
            {r.name === 'libraries' && <Libraries />}
            {r.name === 'settings' && <Settings page={r.page} />}
            {r.name === 'downloads' && <Downloads />}
          </ErrorBoundary>
        </Shown.Provider>
      </Opened.Provider>
    </main>
  );
});
