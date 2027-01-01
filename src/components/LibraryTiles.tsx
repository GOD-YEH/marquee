import type { Item } from '../api/jellyfin';
import { useApp } from '../ctx';
import { imageWidth } from './Card';
import Img from './Img';

/** Library types the app can browse; others (music, books, live TV) aren't offered. */
export const SUPPORTED_LIBS = new Set(['movies', 'tvshows', 'boxsets', 'homevideos', 'musicvideos', 'mixed', undefined]);

/** Libraries as wide tiles: the library's art, darkened at the bottom under its name. Used on Home and Libraries. */
export default function LibraryTiles({ libs }: { libs: Item[] }) {
  const { jf, go } = useApp();
  return (
    <div className="tiles">
      {libs.map((v) => (
        <button key={v.Id} className="tile" onClick={() => go({ name: 'library', id: v.Id, title: v.Name, collectionType: v.CollectionType })}>
          <Img art={jf.primary(v, imageWidth(360))} alt="" fallback="" wide />
          <span className="tile-name">{v.Name}</span>
        </button>
      ))}
    </div>
  );
}

/** The tiles while the libraries are on their way. */
export function SkeletonTiles({ count = 4 }: { count?: number }) {
  return (
    <div className="tiles breathes" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div className="tile skel" key={i} />
      ))}
    </div>
  );
}
