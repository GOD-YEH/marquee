import type { CardVariant } from './Card';

/** Grey stand-ins for cards while they load, so the layout doesn't jump when they arrive. */
export function SkeletonCard({ variant = 'poster' }: { variant?: CardVariant }) {
  return (
    <div className={`card ${variant}`} aria-hidden="true">
      <div className="card-art skel" />
      <div className="card-meta">
        <div className="skel skel-line" />
        <div className="skel skel-line short" />
      </div>
    </div>
  );
}

export function SkeletonRow({ variant = 'poster', count = 8 }: { variant?: CardVariant; count?: number }) {
  return (
    <section className="row" aria-hidden="true">
      <div className="row-head">
        <div className="skel skel-heading" />
      </div>
      <div className={`row-scroll ${variant}`}>
        {Array.from({ length: count }, (_, i) => (
          <SkeletonCard key={i} variant={variant} />
        ))}
      </div>
    </section>
  );
}

export function SkeletonGrid({ count = 18 }: { count?: number }) {
  return (
    <div className="grid" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  );
}
