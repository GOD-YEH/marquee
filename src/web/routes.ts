// Web only: every screen has a URL, so links can be shared, the page can be
// reloaded and the browser's back and forward buttons move through the app.
//
//   /                     Home
//   /library/:id          A library (its sort and filters stay in the app)
//   /item/:id             A title page (?season=ID for a show's season)
//   /person/:id           A person
//   /search?q=…           Search
//   /favorites            Favorites
//   /settings             Settings
//
// Each history entry also stores the whole screen stack, so going back
// restores the screens behind the current one exactly as they were.
import type { Route } from '../ctx';

const enc = encodeURIComponent;

export function routeToPath(r: Route): string {
  switch (r.name) {
    case 'home':
      return '/';
    case 'library':
      return `/library/${enc(r.id)}`;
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
      return '/settings';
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
  if (a === 'library' && b) return { name: 'library', id: b, title: '' };
  if (a === 'item' && b) return { name: 'detail', id: b, seasonId: q.get('season') || undefined };
  if (a === 'person' && b) return { name: 'person', id: b, title: '' };
  if (a === 'search') return { name: 'search' };
  if (a === 'favorites') return { name: 'favorites' };
  if (a === 'libraries') return { name: 'libraries' };
  if (a === 'settings') return { name: 'settings' };
  return { name: 'home' };
}

/** The stack to start with: the one saved in this history entry (a reload), else Home plus the linked screen. */
export function initialStack(): Route[] {
  const saved = history.state?.stack;
  if (Array.isArray(saved) && saved.length) return saved as Route[];
  const r = pathToRoute(location);
  return r.name === 'home' ? [r] : [{ name: 'home' }, r];
}

export function pushStack(stack: Route[]) {
  history.pushState({ stack }, '', routeToPath(stack[stack.length - 1]));
}

export function replaceStack(stack: Route[]) {
  // Keep the query (e.g. ?q= on Search) when the screen itself hasn't changed.
  const path = routeToPath(stack[stack.length - 1]);
  const keep = location.pathname === path.split('?')[0] && !path.includes('?') ? location.search : '';
  history.replaceState({ stack }, '', path + keep);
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
