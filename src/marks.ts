// Watched, Favorite and the watchlist, as every button and menu uses them: they change at once, everywhere the title
// shows (src/titles.ts), and go back with a message if the server says no.
import type { Item } from './api/jellyfin';
import { useApp } from './ctx';
import { watchedChanged } from './downloads';
import { setFavorite, setPlayed, setSaved, useUserData } from './titles';
import { notify } from './toast';
import { isSaved } from './watchlist';

/** What can be saved for later: a film or a whole show. */
export const canSave = (it: Item) => it.Type === 'Movie' || it.Type === 'Series';

export function useMarks(item: Item) {
  const { jf, changed } = useApp();
  const data = useUserData(item);
  const played = !!data.Played;
  const favorite = !!data.IsFavorite;
  const saved = isSaved(data);
  const run = (what: string, change: Promise<unknown>) =>
    change.then(changed, (e) => notify(`Couldn’t update ${what}. ${e?.message || e}`, 'error'));
  return {
    played,
    favorite,
    saved,
    togglePlayed: () => run('watched status', setPlayed(jf, item, !played).then(watchedChanged)),
    toggleFavorite: () => run('Favorites', setFavorite(jf, item, !favorite)),
    toggleSaved: () => run('your watchlist', setSaved(jf, item, !saved)),
  };
}
