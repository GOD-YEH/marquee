import { useEffect, useState } from 'react';
import { formatRuntime, type Item } from '../api/jellyfin';
import { useApp } from '../ctx';
import { useOpen } from './Card';
import { PlayIcon, StarIcon } from './Icons';

/** Rotating full-bleed spotlight at the top of Home. */
export default function Hero({ items }: { items: Item[] }) {
  const { jf, play } = useApp();
  const open = useOpen();
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (items.length < 2 || paused) return;
    const t = setInterval(() => setI((x) => (x + 1) % items.length), 9000);
    return () => clearInterval(t);
  }, [items.length, paused]);

  if (!items.length) return <div className="hero hero-empty" />;
  const it = items[i % items.length];
  const logo = jf.logo(it);

  return (
    <section className="hero" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      {items.map((x, idx) => (
        <div
          key={x.Id}
          className={`hero-bg ${idx === i % items.length ? 'on' : ''}`}
          style={{ backgroundImage: `url("${jf.backdrop(x, 1920) || ''}")` }}
        />
      ))}
      <div className="hero-shade" />
      <div className="hero-body" key={it.Id}>
        {logo ? <img className="hero-logo" src={logo} alt={it.Name} /> : <h1 className="hero-title">{it.Name}</h1>}
        <div className="meta-line">
          {it.CommunityRating ? (
            <span className="rating">
              <StarIcon /> {it.CommunityRating.toFixed(1)}
            </span>
          ) : null}
          {it.ProductionYear && <span>{it.ProductionYear}</span>}
          {it.OfficialRating && <span className="pill">{it.OfficialRating}</span>}
          {it.Type === 'Movie' && it.RunTimeTicks ? <span>{formatRuntime(it.RunTimeTicks)}</span> : null}
          {it.Type === 'Series' && it.ChildCount ? <span>{it.ChildCount} Seasons</span> : null}
          {it.Genres?.slice(0, 3).map((g) => <span key={g}>{g}</span>)}
        </div>
        {it.Overview && <p className="hero-overview">{it.Overview}</p>}
        <div className="btns">
          <button className="btn primary" onClick={() => play(it)}>
            <PlayIcon size={18} /> Play
          </button>
          <button className="btn glass" onClick={() => open(it)}>
            More Info
          </button>
        </div>
      </div>
      {items.length > 1 && (
        <div className="hero-dots">
          {items.map((x, idx) => (
            <button key={x.Id} className={idx === i % items.length ? 'on' : ''} onClick={() => setI(idx)} aria-label={x.Name} />
          ))}
        </div>
      )}
    </section>
  );
}
