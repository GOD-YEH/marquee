// What was searched for lately, for the empty Search page: a search counts once something was opened from
// it. Kept on this device, forgotten on signing out.
const KEY = 'marquee.searches';
const MAX = 8;

const read = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
};
const write = (list: string[]) => {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: they aren't remembered.
  }
};

export const recentSearches = read;
export const clearSearches = () => write([]);
export function rememberSearch(term: string) {
  const t = term.trim();
  if (t) write([t, ...read().filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, MAX));
}
