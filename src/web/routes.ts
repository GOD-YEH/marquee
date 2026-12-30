// Web only: every screen has a URL, so links can be shared, the page can be
// reloaded and the browser's back and forward buttons move through the app.
//
//   /                     Home
//   /library/:id          A library (its sort and filters stay in the app; ?sort=recent for what's new)
//   /item/:id             A title page (?season=ID for a show's season)
//   /person/:id           A person
//   /search?q=…           Search
//   /favorites            Favorites
//   /settings             Settings (/settings/skipping and /settings/keys, its own pages)
//
// Each history entry also stores the whole screen stack, so going back
// restores the screens behind the current one exactly as they were, and how
// many of the app's own pages came before it. The player is an entry of its
// own while it's open (playerInHistory).
import type { Route } from '../ctx';

const enc = encodeURIComponent;

export function routeToPath(r: Route): string {
  switch (r.name) {
    case 'home':
      return '/';
    case 'library':
      return `/library/${enc(r.id)}${r.recent ? '?sort=recent' : ''}`;
    case 'detail':
      return `/item/${enc(r.id)}${r.seasonId ? `?season=${enc(r.seasonId)}` : ''}`;
    case 'person':
      return `/person/${enc(r.id)}`;
    case 'search':
      return '/search';
    case 'favorites':
      return '/favorites';
    case 'libraries':
      return '/libraries';
    case 'settings':
      return r.page ? `/settings/${r.page}` : '/settings';
    // Only the desktop app has downloads; the web version never opens this.
    case 'downloads':
      return '/downloads';
  }
}

/** decodeURIComponent throws on a stray "%" (a mistyped or cut-off link); keep such a part as typed. */
function decode(part: string) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** The screen a URL points at. Titles that aren't in the URL are filled in once they load. */
export function pathToRoute(loc: { pathname: string; search: string }): Route {
  const parts = loc.pathname.split('/').filter(Boolean).map(decode);
  const q = new URLSearchParams(loc.search);
  const [a, b] = parts;
  if (a === 'library' && b) return { name: 'library', id: b, title: '', ...(q.get('sort') === 'recent' && { recent: true as const }) };
  if (a === 'item' && b) return { name: 'detail', id: b, seasonId: q.get('season') || undefined };
  if (a === 'person' && b) return { name: 'person', id: b, title: '' };
  if (a === 'search') return { name: 'search' };
  if (a === 'favorites') return { name: 'favorites' };
  if (a === 'libraries') return { name: 'libraries' };
  if (a === 'settings') return b === 'skipping' || b === 'keys' ? { name: 'settings', page: b } : { name: 'settings' };
  return { name: 'home' };
}

/** The stack to start with: the one saved in this history entry (a reload), else Home plus the linked screen, and what that's in. */
export function initialStack(): Route[] {
  const saved = history.state?.stack;
  if (Array.isArray(saved) && saved.length) return saved as Route[];
  const r = pathToRoute(location);
  if (r.name === 'home') return [r];
  return r.name === 'settings' && r.page ? [{ name: 'home' }, { name: 'settings' }, r] : [{ name: 'home' }, r];
}

/** How many of the app's own pages the browser's Back can go through from here. */
export const stepsBack = (): number => history.state?.n ?? 0;

export function pushStack(stack: Route[]) {
  history.pushState({ stack, n: stepsBack() + 1 }, '', routeToPath(stack[stack.length - 1]));
}

export function replaceStack(stack: Route[]) {
  // Keep the query (e.g. ?q= on Search) when the screen itself hasn't changed.
  const path = routeToPath(stack[stack.length - 1]);
  const keep = location.pathname === path.split('?')[0] && !path.includes('?') ? location.search : '';
  history.replaceState({ stack, n: stepsBack(), player: atPlayer() }, '', path + keep);
}

const atPlayer = (): boolean => history.state?.player === true;

/**
 * Makes the open player a page over the screen it was opened from, so the browser's Back closes it
 * rather than leaving that screen. There's no going forward to it again.
 */
export function playerInHistory(player: { onActive(cb: (on: boolean) => void): unknown; stop(): Promise<void> }) {
  let open = false;
  // Reloaded while a video played: the player is gone, so its page goes too.
  if (atPlayer()) history.back();
  player.onActive((on) => {
    open = on;
    if (on && !atPlayer()) history.pushState({ ...history.state, player: true }, '');
    else if (!on && atPlayer()) history.back();
  });
  window.addEventListener('popstate', () => {
    if (open && !atPlayer()) void player.stop();
    else if (!open && atPlayer()) history.back();
  });
}

/** The search term in the address bar, for opening /search?q=… directly. */
export function searchTermFromUrl() {
  return location.pathname === '/search' ? new URLSearchParams(location.search).get('q') || '' : '';
}

/** Keep ?q= in step with the search box, without adding a history entry per keystroke. */
export function setSearchTermInUrl(term: string) {
  if (location.pathname !== '/search') return;
  const q = term.trim();
  history.replaceState(history.state, '', q ? `/search?q=${enc(q)}` : '/search');
}
