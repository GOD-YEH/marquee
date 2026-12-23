// What was searched for lately, for the empty Search page: a search counts once something was opened from
// it. Kept on this device for the person who searched, until they sign out or somebody else searches here.
const KEY = 'marquee.searches';
const MAX = 8;

export function recentSearches(userId: string): string[] {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || 'null');
    return kept?.userId === userId && Array.isArray(kept.terms) ? kept.terms.filter((x: unknown) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberSearch(userId: string, term: string) {
  const t = term.trim();
  if (!t) return;
  const terms = [t, ...recentSearches(userId).filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify({ userId, terms }));
  } catch {
    // Storage blocked: they aren't remembered.
  }
}

export function clearSearches() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Blocked: then nothing was kept either.
  }
}
