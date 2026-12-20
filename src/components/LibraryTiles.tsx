import type { Item } from '../api/jellyfin';
import { useApp } from '../ctx';

/** Library types the app can browse; others (music, books, live TV) aren't offered. */
export const SUPPORTED_LIBS = new Set(['movies', 'tvshows', 'boxsets', 'homevideos', 'musicvideos', 'mixed', undefined]);

/** Libraries as wide tiles: the library's art, darkened at the bottom under its name. Used on Home and Libraries. */
export default function LibraryTiles({ libs }: { libs: Item[] }) {
  const { jf, go } = useApp();
  return (
    <div className="tiles">
      {libs.map((v) => (
        <button
          key={v.Id}
          className="tile"
          onClick={() => go({ name: 'library', id: v.Id, title: v.Name, collectionType: v.CollectionType })}
          style={{ backgroundImage: `url("${jf.image(v.Id, 'Primary', v.ImageTags?.Primary, { maxWidth: 600 }) || ''}")` }}
        >
          <span>{v.Name}</span>
        </button>
      ))}
    </div>
  );
}
