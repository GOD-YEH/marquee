import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Item, Jellyfin } from './api/jellyfin';

export type SettingsPage = 'skipping' | 'keys';

export type Route =
  | { name: 'home' }
  /**
   * `inside`: a folder or collection opened from its card, so it belongs to the place it was opened in.
   * `recent`: opened from what's new in it, so it's in that order this time.
   */
  | { name: 'library'; id: string; title: string; collectionType?: string; inside?: true; recent?: true }
  | { name: 'detail'; id: string; seasonId?: string }
  | { name: 'person'; id: string; title: string }
  | { name: 'search' }
  | { name: 'favorites' }
  | { name: 'libraries' }
  /** `page`: one further in, opened from its row. */
  | { name: 'settings'; page?: SettingsPage }
  /** Desktop app only (src/downloads.ts). */
  | { name: 'downloads' };

export interface PlayOptions {
  mediaSourceId?: string;
  audioIndex?: number;
  subtitleIndex?: number;
  /** true = start from the beginning even if there is a resume point */
  fromStart?: boolean;
  /** Start here (ticks) and not where it was left: trying again after an error. */
  startTicks?: number;
  /** Which track pickers the user changed; those choices are kept for the rest of the show. */
  remember?: { audio?: boolean; sub?: boolean };
}

/** Where a title's menu is opened, and what else can be done with the title there. */
export interface MenuFrom {
  /** The button that opens it, which it doesn't cover. */
  under?: DOMRect;
  /** Starts choosing several, with this one. */
  select?: () => void;
  /** Takes it out of Continue Watching. */
  remove?: () => void;
}

/** What screens can do. These stay the same for as long as someone is signed in, so using them never redraws anything. */
export interface AppCtx {
  jf: Jellyfin;
  /** Opens a screen. `from` is the artwork that was clicked, which grows into the new screen's (src/transition.ts). */
  go: (r: Route, from?: Element | null) => void;
  back: () => void;
  /** Goes to one of the places in the header or the tab bar (src/navigation.ts). */
  place: (r: Route) => void;
  play: (item: Item, opts?: PlayOptions) => void;
  /** It's likely to be played next: what that needs from the server is asked for now (src/play.ts, onWay). */
  ready: (item: Item, opts?: PlayOptions) => void;
  signOut: () => void;
  /** Open the actions menu for an item at a point in the window. */
  openMenu: (item: Item, x: number, y: number, from?: MenuFrom) => void;
  /** Watched state or favorites changed here: lists made from them load again. */
  changed: () => void;
}

export interface Views {
  /** The libraries Marquee can show (movies, shows and other videos). */
  items: Item[];
  /** "error" while the server can't be reached and none are known from last time; it's asked again by itself. */
  status: 'loading' | 'ready' | 'error';
  error?: string;
  reload: () => void;
}

/** What changes while the app runs. Only what shows these redraws with them. */
export interface NowCtx {
  views: Views;
  /** Goes up whenever playback ends or watched state changes, so lists made from it can load again. */
  refreshKey: number;
  /** Goes up, with refreshKey, when someone asks for the page again: then all of it loads again. */
  asked: number;
}

export const Ctx = createContext<AppCtx>(null as unknown as AppCtx);
export const Now = createContext<NowCtx>(null as unknown as NowCtx);
/** Whether the screen around it is the one on top. Those under it stay in the page, hidden. */
export const Shown = createContext(true);
/** When the screen around it opened (performance.now()). */
export const Opened = createContext(0);

export const useApp = () => useContext(Ctx);
export const useNow = () => useContext(Now);
export const useShown = () => useContext(Shown);

/** refreshKey for a screen that can wait: while hidden it stays put, and catches up once shown again. */
export function useRefreshWhenShown() {
  const { refreshKey } = useNow();
  const shown = useShown();
  const last = useRef(refreshKey);
  if (shown) last.current = refreshKey;
  return last.current;
}

/** The class for something that turns up after its screen did, because its data was on the way: it fades in, once. */
export function useArrive() {
  const opened = useContext(Opened);
  const [late] = useState(() => performance.now() - opened > 100);
  return late ? 'arrive' : '';
}

let title = '';
const titleListeners = new Set<() => void>();

/** Names the window (and the browser tab) after this screen while it's on top: "Inception · Marquee". */
export function useTitle(name = '') {
  const shown = useShown();
  useEffect(() => {
    if (!shown) return;
    title = name;
    document.title = name ? `${name} · Marquee` : 'Marquee';
    titleListeners.forEach((l) => l());
  }, [shown, name]);
}

/** The name of the screen on top (a phone's header shows it once the page's own heading has scrolled away). */
export const useScreenTitle = () =>
  useSyncExternalStore(
    (l) => {
      titleListeners.add(l);
      return () => titleListeners.delete(l);
    },
    () => title,
  );

export interface Loaded<T> {
  data?: T;
  /** Why there's nothing to show. */
  error?: string;
  /** Why the last try failed, also when older data is still showing. */
  failed?: string;
  loading: boolean;
  reload: () => void;
}

/**
 * Run an async loader; re-runs when deps change, or when reload() is called (a Try Again button).
 * `initial` is shown until the first answer. A failed refresh keeps what's on screen. What didn't
 * come is asked for again with the next refresh, which is when the server is back; all of it is when
 * someone reloads the page.
 */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], initial?: T): Loaded<T> {
  const [state, setState] = useState<Omit<Loaded<T>, 'reload'>>({ data: initial, loading: true });
  const [attempt, setAttempt] = useState(0);
  const missing = useRef(true);
  const refresh = useRefreshWhenShown();
  const seen = useRef(refresh);
  // Only what's on the page they asked on. The ones under it catch up as after any other refresh.
  const { asked } = useNow();
  const heard = useRef(asked);
  if (!useShown()) heard.current = asked;
  useEffect(() => {
    let alive = true;
    missing.current = true;
    seen.current = refresh;
    // Trying again after an error shows it's loading, not the old error.
    setState((s) => (s.loading ? s : { data: s.data, loading: true }));
    fn().then(
      (data) => {
        if (!alive) return;
        missing.current = false;
        setState({ data, loading: false });
      },
      (e) => {
        if (!alive) return;
        const failed = e?.message || String(e);
        setState((s) => ({ data: s.data, error: s.data === undefined ? failed : undefined, failed, loading: false }));
      },
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);
  // After the effect above, which has seen this refresh already where `deps` include it.
  useEffect(() => {
    const again = heard.current !== asked;
    heard.current = asked;
    if ((missing.current || again) && seen.current !== refresh) setAttempt((n) => n + 1);
  }, [refresh, asked]);
  return { ...state, reload: () => setAttempt((n) => n + 1) };
}
