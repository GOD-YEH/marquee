import { createContext, useContext, useEffect, useState } from 'react';
import type { Item, Jellyfin } from './api/jellyfin';

export type Route =
  | { name: 'home' }
  | { name: 'library'; id: string; title: string; collectionType?: string }
  | { name: 'detail'; id: string; seasonId?: string }
  | { name: 'person'; id: string; title: string }
  | { name: 'search' }
  | { name: 'favorites' }
  | { name: 'libraries' }
  | { name: 'settings' }
  /** Desktop app only (src/downloads.ts). */
  | { name: 'downloads' };

export interface PlayOptions {
  mediaSourceId?: string;
  audioIndex?: number;
  subtitleIndex?: number;
  /** true = start from the beginning even if there is a resume point */
  fromStart?: boolean;
  /** Which track pickers the user changed; those choices are kept for the rest of the show. */
  remember?: { audio?: boolean; sub?: boolean };
}

export interface AppCtx {
  jf: Jellyfin;
  route: Route;
  go: (r: Route) => void;
  back: () => void;
  /** The phone's tab bar: Home, or one of [TAB_ROUTES] opened over Home (see App.tsx). */
  tab: (r: Route) => void;
  play: (item: Item, opts?: PlayOptions) => void;
  /** Increments whenever playback ends so screens can refetch watched state. */
  refreshKey: number;
  views: Item[];
  signOut: () => void;
  /** Show a short message at the bottom of the window. */
  notify: (msg: string, kind?: 'info' | 'error') => void;
  /** Tell the window title what an item is called once it has loaded. */
  nameItem: (id: string, name: string) => void;
  /** Open the actions menu for an item at a point in the window. */
  openMenu: (item: Item, x: number, y: number) => void;
}

export const Ctx = createContext<AppCtx>(null as unknown as AppCtx);
export const useApp = () => useContext(Ctx);

/** Run an async loader; re-runs when deps change, or when reload() is called (e.g. from a Try Again button). */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fn()
      .then((data) => alive && setState({ data, loading: false }))
      // A failed background refresh keeps what's on screen; only a first load shows the error.
      .catch((e) => alive && setState((s) => (s.data !== undefined ? { data: s.data, loading: false } : { error: e?.message || String(e), loading: false })));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);
  return { ...state, reload: () => setAttempt((n) => n + 1) };
}

