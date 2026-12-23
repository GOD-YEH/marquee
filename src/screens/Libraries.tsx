import { useNow, useTitle } from '../ctx';
import Empty from '../components/Empty';
import ErrorBox from '../components/ErrorBox';
import { LibrariesIcon } from '../components/Icons';
import LibraryTiles, { SkeletonTiles } from '../components/LibraryTiles';

/** Libraries (the phone's tab bar): the same tiles as on Home, as many to a row as fit. */
export default function Libraries() {
  const { views } = useNow();
  useTitle('Libraries');
  return (
    <div className="page libraries">
      <div className="page-head">
        <h1>Libraries</h1>
      </div>
      {views.status === 'loading' && <SkeletonTiles />}
      {views.status === 'error' && <ErrorBox whole title="Couldn’t load your libraries" detail={views.error} onRetry={views.reload} />}
      {views.status === 'ready' &&
        (views.items.length ? (
          <LibraryTiles libs={views.items} />
        ) : (
          <Empty icon={<LibrariesIcon size={28} />} title="No libraries yet" text="Libraries of movies, shows and other videos on your server show up here." />
        ))}
    </div>
  );
}
