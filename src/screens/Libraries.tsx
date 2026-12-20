import { useApp } from '../ctx';
import LibraryTiles, { SUPPORTED_LIBS } from '../components/LibraryTiles';

/** Libraries (the phone's tab bar): the same tiles as on Home, as many to a row as fit. */
export default function Libraries() {
  const { views } = useApp();
  const libs = views.filter((v) => SUPPORTED_LIBS.has(v.CollectionType));
  return (
    <div className="page libraries">
      <div className="page-head">
        <h1>Libraries</h1>
      </div>
      {libs.length ? (
        <LibraryTiles libs={libs} />
      ) : (
        // The libraries come with the server's first answer (retried until it answers).
        <div className="tiles" aria-hidden="true">
          <div className="tile skel" />
          <div className="tile skel" />
        </div>
      )}
    </div>
  );
}
