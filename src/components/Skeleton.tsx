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

/** The title page's header while the item loads: title, a line of facts and the action buttons. */
export function SkeletonDetail() {
  return (
    <div className="detail" aria-hidden="true">
      <div className="detail-body">
        <div className="detail-head">
          <div className="skel skel-title" />
          <div className="skel skel-line" style={{ width: 260 }} />
          <div className="skel skel-line" style={{ width: '90%', marginTop: 'var(--sp-5)' }} />
          <div className="skel skel-line" style={{ width: '70%' }} />
          <div className="skel-actions">
            <div className="skel skel-btn" />
            <div className="skel skel-btn" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Episode rows while a season loads (goes inside the .episodes list). */
export function SkeletonEpisodes({ count = 3 }: { count?: number }) {
  return (
    <div aria-hidden="true" style={{ display: 'contents' }}>
      {Array.from({ length: count }, (_, i) => (
        <div className="episode" key={i} style={{ cursor: 'default' }}>
          <div className="episode-art skel" />
          <div className="episode-info" style={{ flex: 1 }}>
            <div className="skel skel-line" style={{ width: '40%', height: 16 }} />
            <div className="skel skel-line" style={{ width: '85%' }} />
            <div className="skel skel-line short" />
          </div>
        </div>
      ))}
    </div>
  );
}
