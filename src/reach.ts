// Whether the server answers, as the app's own requests find out (src/api/jellyfin.ts). While it can't be
// reached, App.tsx asks it again by itself; once it answers, what's on screen is brought up to date and
// what couldn't be loaded is tried again (docs/STANDARDS.md §6).
import { useEffect, useRef } from 'react';

/** "back" and "away" are told once each; "doubt" when a picture didn't come, which may be the first sign. */
type News = 'back' | 'away' | 'doubt';

let away = false;
const listeners = new Set<(news: News) => void>();
const tell = (news: News) => [...listeners].forEach((l) => l(news));

/** A request got an answer from the server, whatever it was, or couldn't reach it. */
export function reached(there: boolean) {
  if (away !== there) return;
  away = !there;
  tell(there ? 'back' : 'away');
}

/** A picture didn't come. Perhaps the server doesn't have it; perhaps the server isn't there. */
export function doubt() {
  if (!away) tell('doubt');
}

export function onReach(listener: (news: News) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Runs `again` once the server is back, for as long as something waits for it. */
export function useOnBack(waiting: boolean, again: () => void) {
  const run = useRef(again);
  run.current = again;
  useEffect(() => (waiting ? onReach((news) => news === 'back' && run.current()) : undefined), [waiting]);
}
