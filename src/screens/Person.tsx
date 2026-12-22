import { useState } from 'react';
import { formatDate, type Item } from '../api/jellyfin';
import { useApp, useAsync, useRefreshWhenShown, useTitle } from '../ctx';
import Card, { imageWidth } from '../components/Card';
import Clamp from '../components/Clamp';
import Img from '../components/Img';
import ErrorBox from '../components/ErrorBox';
import { SkeletonGrid } from '../components/Skeleton';
import Empty from '../components/Empty';
import { HeartIcon } from '../components/Icons';
import { useMarks } from '../marks';
import { known } from '../titles';

/** "Born Mar 4, 1978 in Bergen, Norway", and when they died. */
function life(p: Item) {
  const place = p.ProductionLocations?.[0];
  const born = p.PremiereDate ? `Born ${formatDate(p.PremiereDate)}${place ? ` in ${place}` : ''}` : '';
  return [born, p.EndDate ? `Died ${formatDate(p.EndDate)}` : ''].filter(Boolean).join(' · ');
}

export default function Person({ id, title: given }: { id: string; title: string }) {
  const { jf } = useApp();
  const refreshKey = useRefreshWhenShown();
  const [before] = useState(() => known(id));
  const person = useAsync(() => jf.item(id), [jf, id], before.whole ? before.item : undefined);
  const p = person.data;
  // Opened from a link (web), the name isn't known until the person loads.
  const name = given || p?.Name || '';
  useTitle(name);
  const credits = useAsync(
    () =>
      jf
        .items({ personIds: id, recursive: true, includeItemTypes: 'Movie,Series', sortBy: 'PremiereDate,ProductionYear', sortOrder: 'Descending' })
        .then((r) => r.Items),
    [jf, id, refreshKey],
  );
  const facts = p && life(p);
  return (
    <div className="page person-page">
      <div className="person-head">
        <div className="person-photo" data-art-target>
          <Img art={p && jf.primary(p, imageWidth(200))} alt={name} fallback={p ? name : ''} />
        </div>
        <h1>{name || <span className="skel skel-title" />}</h1>
        <div className="person-facts">
          {facts && <div className="muted">{facts}</div>}
          {p && <FavoritePerson person={{ ...p, Type: 'Person' }} />}
        </div>
        {p?.Overview && <Clamp text={p.Overview} lines={5} className="overview person-bio" />}
        {!p && person.loading && (
          <div className="person-bio" aria-hidden="true">
            {[100, 96, 98, 60].map((w) => (
              <div key={w} className="skel skel-line" style={{ width: `${w}%` }} />
            ))}
          </div>
        )}
      </div>
      {person.error && <ErrorBox title={`Couldn’t load ${given ? `more about ${given}` : 'this person'}.`} detail={person.error} onRetry={person.reload} />}
      <h2 className="section-title">In Your Library</h2>
      {credits.loading && !credits.data && <SkeletonGrid count={6} />}
      {credits.error && <ErrorBox title={`Couldn’t load ${name ? `${name}'s` : 'their'} titles.`} detail={credits.error} onRetry={credits.reload} />}
      {credits.data?.length === 0 && <Empty title="Not in your library" text={`None of the movies or shows with ${name} are in your library.`} />}
      <div className="grid">
        {credits.data?.map((it) => (
          <Card key={it.Id} item={it} />
        ))}
      </div>
    </div>
  );
}

function FavoritePerson({ person }: { person: Item }) {
  const { favorite, toggleFavorite } = useMarks(person);
  return (
    <button className={`btn glass sm ${favorite ? 'on fav' : ''}`} onClick={toggleFavorite} aria-pressed={favorite}>
      <HeartIcon size={16} filled={favorite} /> {favorite ? 'Favorite' : 'Add to Favorites'}
    </button>
  );
}
