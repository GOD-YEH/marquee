// What Home showed last time. The app opens with it and brings it up to date in place, rather than
// starting from an empty page every time. On the desktop it's kept until you sign out; on the web, like
// the sign-in, for as long as the tab is open.
import { useEffect, useState } from 'react';
import type { Item, Session } from './api/jellyfin';
import { useApp, useAsync, type Loaded } from './ctx';
import { IS_WEB } from './platform';
import { learn } from './titles';

const PREFIX = 'marquee.last.';
const store = () => (IS_WEB ? sessionStorage : localStorage);
const keyOf = (s: Session, what: string) => `${PREFIX}${s.server}|${s.userId}|${what}`;

export function recall<T = Item>(s: Session, what: string): T[] | undefined {
  try {
    const items = JSON.parse(store().getItem(keyOf(s, what)) ?? 'null');
    if (!Array.isArray(items)) return undefined;
    learn(items, 0);
    return items;
  } catch {
    return undefined;
  }
}

export function keep(s: Session, what: string, items: unknown[]) {
  try {
    store().setItem(keyOf(s, what), JSON.stringify(items));
  } catch {
    // Storage full or blocked: Home starts empty next time.
  }
}

/** Forgets it all: someone signed out. */
export function clearKept() {
  try {
    for (const k of Object.keys(store())) if (k.startsWith(PREFIX)) store().removeItem(k);
  } catch {
    // Blocked: then nothing was kept either.
  }
}

/** useAsync for a list (of titles, unless it says otherwise), starting from what it was last time. */
export function useKept<T = Item>(what: string, load: () => Promise<T[]>, deps: unknown[]): Loaded<T[]> {
  const { jf } = useApp();
  const [before] = useState(() => recall<T>(jf.s, what));
  const r = useAsync(load, deps, before);
  useEffect(() => {
    if (r.data && r.data !== before) keep(jf.s, what, r.data);
  }, [jf, what, r.data, before]);
  return r;
}
