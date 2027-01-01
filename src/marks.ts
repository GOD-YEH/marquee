// Watched and Favorite, as every button and menu uses them: they change at once, everywhere the title
// shows (src/titles.ts), and go back with a message if the server says no.
import type { Item } from './api/jellyfin';
import { useApp } from './ctx';
import { watchedChanged } from './downloads';
import { setFavorite, setPlayed, useUserData } from './titles';
import { notify } from './toast';

export function useMarks(item: Item) {
  const { jf, changed } = useApp();
  const data = useUserData(item);
  const played = !!data.Played;
  const favorite = !!data.IsFavorite;
  const run = (what: string, change: Promise<unknown>) =>
    change.then(changed, (e) => notify(`Couldn’t update ${what}. ${e?.message || e}`, 'error'));
  return {
    played,
    favorite,
    togglePlayed: () => run('watched status', setPlayed(jf, item, !played).then(watchedChanged)),
    toggleFavorite: () => run('Favorites', setFavorite(jf, item, !favorite)),
  };
}
