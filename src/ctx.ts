import { createContext, useContext, useEffect, useState } from 'react';
import type { Item, Jellyfin } from './api/jellyfin';

export type Route =
  | { name: 'home' }
  | { name: 'library'; id: string; title: string; collectionType?: string }
  | { name: 'detail'; id: string; seasonId?: string }
  | { name: 'person'; id: string; title: string }
  | { name: 'search' }
  | { name: 'favorites' }
  | { name: 'settings' };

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
  play: (item: Item, opts?: PlayOptions) => void;
  /** Increments whenever playback ends so screens can refetch watched state. */
  refreshKey: number;
  views: Item[];
  signOut: () => void;
}

export const Ctx = createContext<AppCtx>(null as unknown as AppCtx);
export const useApp = () => useContext(Ctx);

/** Run an async loader; re-runs when deps change. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fn()
      .then((data) => alive && setState({ data, loading: false }))
      .catch((e) => alive && setState({ error: e?.message || String(e), loading: false }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}
