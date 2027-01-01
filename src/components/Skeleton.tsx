import type { CardVariant } from './Card';
import { RowHead } from './Row';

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

/** A row on its way, under its heading when that's known already. */
export function SkeletonRow({ variant = 'poster', count = 10, title }: { variant?: CardVariant; count?: number; title?: string }) {
  return (
    <section className="row" aria-hidden="true">
      <div className="row-head">{title ? <h2>{title}</h2> : <div className="skel skel-heading" />}</div>
      <div className={`row-scroll breathes ${variant}`}>
        {Array.from({ length: count }, (_, i) => (
          <SkeletonCard key={i} variant={variant} />
        ))}
      </div>
    </section>
  );
}

export function SkeletonGrid({ count = 24 }: { count?: number }) {
  return (
    <div className="grid breathes" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  );
}

/** Cast & Crew on its way. */
export function SkeletonPeople({ count = 10 }: { count?: number }) {
  return (
    <section className="row" aria-hidden="true">
      <RowHead title="Cast & Crew" />
      <div className="row-scroll breathes people">
        {Array.from({ length: count }, (_, i) => (
          <div className="person" key={i}>
            <div className="person-art skel" />
            <div className="skel skel-line" />
          </div>
        ))}
      </div>
    </section>
  );
}

/** The title page while nothing is known about the title yet: its name, a line of facts and the buttons. */
export function SkeletonDetail() {
  return (
    <div className="detail" aria-hidden="true">
      <div className="detail-body">
        <div className="detail-head breathes">
          <div className="skel skel-title" />
          <div className="skel skel-line" style={{ width: 260 }} />
          <div className="skel skel-line" style={{ width: '90%', marginTop: 'var(--sp-5)' }} />
          <div className="skel skel-line" style={{ width: '70%' }} />
          <div className="btns">
            <div className="skel skel-btn" />
            <div className="skel skel-btn round" />
            <div className="skel skel-btn round" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Episode rows while a season loads (goes inside the .episodes list). */
export function SkeletonEpisodes({ count = 4 }: { count?: number }) {
  return (
    <div aria-hidden="true" style={{ display: 'contents' }}>
      {Array.from({ length: count }, (_, i) => (
        <div className="episode breathes" key={i}>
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
