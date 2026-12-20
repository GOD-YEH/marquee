import { useEffect } from 'react';
import { useApp, useAsync } from '../ctx';
import Card from '../components/Card';
import Img from '../components/Img';
import ErrorBox from '../components/ErrorBox';
import { SkeletonGrid } from '../components/Skeleton';
import Empty from '../components/Empty';

export default function Person({ id, title: given }: { id: string; title: string }) {
  const { jf, refreshKey, nameItem } = useApp();
  const person = useAsync(() => jf.item(id), [jf, id]);
  // Opened from a link (web), the name isn't known until the person loads.
  const title = given || person.data?.Name || '';
  useEffect(() => {
    if (person.data?.Name) nameItem(id, person.data.Name);
  }, [person.data, id, nameItem]);
  const credits = useAsync(
    () =>
      jf
        .items({ personIds: id, recursive: true, includeItemTypes: 'Movie,Series', sortBy: 'PremiereDate,ProductionYear', sortOrder: 'Descending' })
        .then((r) => r.Items),
    [jf, id, refreshKey],
  );
  const p = person.data;
  return (
    <div className="page person-page">
      <div className="person-head">
        <div className="person-photo">
          <Img src={p && jf.image(p.Id, 'Primary', p.ImageTags?.Primary, { maxWidth: 400 })} alt={title} />
        </div>
        <div>
          <h1>{title}</h1>
          {p?.Overview && <p className="overview clamp">{p.Overview}</p>}
        </div>
      </div>
      <h2 className="section-title">In Your Library</h2>
      {credits.loading && !credits.data && <SkeletonGrid count={6} />}
      {credits.error && <ErrorBox title={`Couldn't load ${title}'s titles.`} detail={credits.error} onRetry={credits.reload} />}
      {credits.data && credits.data.length === 0 && <Empty title="Not in your library" text={`None of the movies or shows with ${title} are in your library.`} />}
      <div className="grid">{credits.data?.map((it) => <Card key={it.Id} item={it} />)}</div>
    </div>
  );
}
