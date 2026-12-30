import { useEffect, useRef, useState } from 'react';
import { formatRuntime, type Item } from '../api/jellyfin';
import { useApp } from '../ctx';
import { reducedMotion } from '../motion';
import { onWay } from '../play';
import { useOpen } from './Card';
import Facts, { seasonsLabel, stars } from './Facts';
import { PlayIcon } from './Icons';
import Img from './Img';
import Logo from './Logo';

/** How long the fade from one pick to the next takes (styles.css, .hero.changing). */
const FADE_MS = 640;
/** How long a pick may take to load before it's shown without its picture. */
const LOAD_MS = 2500;
/** How far a finger goes sideways to turn to the next one. */
const SWIPE = 48;

/** Resolves once these pictures are ready to draw, or it's taken too long. */
const loaded = (urls: (string | undefined)[]) =>
  Promise.race([
    Promise.all(
      urls.map((src) => {
        if (!src) return;
        const img = new Image();
        img.src = src;
        return img.decode().catch(() => undefined);
      }),
    ),
    new Promise((r) => setTimeout(r, LOAD_MS)),
  ]);

/**
 * The picks at the top of Home, each for a while (styles.css, --hero-stay). The lit dot fills up as the
 * time runs, and waits while the pointer or the keyboard is on the pick, or when it's out of sight. When `items` are
 * others, the one that's showing makes way unless it's one of them too. `onShow` hears which one that is.
 */
export default function Hero({ items: latest, onShow }: { items: Item[]; onShow: (it: Item) => void }) {
  const { jf, play, ready } = useApp();
  const open = useOpen();
  const ref = useRef<HTMLElement>(null);
  const [items, setItems] = useState(latest);
  const [at, setAt] = useState(0);
  /** The pick on its way out while the next one fades in over it. */
  const [old, setOld] = useState<Item>();
  const [away, setAway] = useState(false);
  const turn = useRef(0);
  /** The next one is being loaded. */
  const turning = useRef(false);
  /** The keyboard was on the last one, which only a reload takes away. */
  const steered = useRef(false);
  const swipe = useRef<{ x: number; y: number }>();
  const n = items.length;
  const now = items[at % n];

  const to = async (i: number, among = items) => {
    const next = (i + among.length) % among.length;
    const mine = ++turn.current;
    turning.current = among[next].Id !== now.Id;
    if (!turning.current) return;
    await loaded([jf.backdrop(among[next])?.src, jf.logo(among[next])]);
    if (mine !== turn.current) return;
    turning.current = false;
    steered.current = !!ref.current?.querySelector('.hero-body :focus-visible');
    setOld(now);
    setItems(among);
    setAt(next);
  };

  useEffect(() => {
    onShow(now);
    if (steered.current) ref.current?.querySelector<HTMLElement>('.hero-body.on .btn')?.focus({ preventScroll: true });
    steered.current = false;
  }, [now, onShow]);
  // Others have come.
  useEffect(() => {
    if (latest === items) return;
    const still = latest.findIndex((x) => x.Id === now.Id);
    if (still < 0) return void to(0, latest);
    setItems(latest);
    setAt(still);
    if (turning.current) void to(still + 1, latest);
  }, [latest]);

  useEffect(() => {
    if (!old) return;
    const t = window.setTimeout(() => setOld(undefined), FADE_MS);
    return () => window.clearTimeout(t);
  }, [old]);

  // Have the next one ready.
  useEffect(() => {
    if (n < 2) return;
    const next = items[(at + 1) % n];
    const t = window.setTimeout(() => void loaded([jf.backdrop(next)?.src, jf.logo(next)]), 2000);
    return () => window.clearTimeout(t);
  }, [jf, items, at, n]);

  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => setAway(!e.isIntersecting), { threshold: 0.3 });
    seen.observe(ref.current!);
    return () => seen.disconnect();
  }, []);

  return (
    <section
      ref={ref}
      className={`hero ${old ? 'changing' : ''} ${away ? 'away' : ''}`}
      aria-label="Featured"
      onPointerDown={(e) => {
        swipe.current = e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY } : undefined;
      }}
      onPointerUp={(e) => {
        const s = swipe.current;
        swipe.current = undefined;
        if (!s || n < 2) return;
        const [dx, dy] = [e.clientX - s.x, e.clientY - s.y];
        if (Math.abs(dx) > SWIPE && Math.abs(dx) > 1.5 * Math.abs(dy)) void to(at + (dx < 0 ? 1 : -1));
      }}
    >
      <div className="hero-pics">
        {(old ? [old, now] : [now]).map((x) => (
          <div key={x.Id} className={`hero-bg ${x === now ? 'on' : ''}`}>
            <Img art={jf.backdrop(x)} alt="" fallback="" wide />
          </div>
        ))}
      </div>
      <div className="hero-shade" />
      {(old ? [old, now] : [now]).map((it) => (
        <div key={it.Id} className={`hero-body ${it === now ? 'on' : ''}`} aria-hidden={it !== now} {...(it !== now && { inert: '' })}>
          <Logo src={jf.logo(it)} name={it.Name} />
          <Facts
            of={{
              stars: stars(it),
              year: it.ProductionYear,
              length: it.Type === 'Movie' && formatRuntime(it.RunTimeTicks),
              seasons: seasonsLabel(it),
              genres: it.Genres?.slice(0, 2).join(', '),
              rated: it.OfficialRating,
            }}
          />
          {it.Overview && <p className="words">{it.Overview}</p>}
          <div className="btns">
            <button className="btn primary" onClick={() => play(it)} {...onWay(() => ready(it))}>
              <PlayIcon size={18} /> Play
            </button>
            <button className="btn glass" onClick={() => open(it, ref.current?.querySelector('.hero-pics'))}>
              More Info
            </button>
          </div>
        </div>
      ))}
      {n > 1 && (
        <div className="hero-dots">
          {items.map((x, i) => {
            const on = x === now;
            return (
              <button key={i} className={on ? 'on' : ''} onClick={() => void to(i)} aria-label={`Show ${x.Name}`} aria-current={on ? 'true' : undefined}>
                {/* The time it has is the animation of its dot filling up; people who asked for less motion turn it themselves. */}
                <span>{on && !reducedMotion() && <i key={x.Id} onAnimationEnd={() => void to(at + 1)} />}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** The space the picks will take, while they're on their way. */
export function SkeletonHero() {
  return (
    <section className="hero" aria-hidden="true">
      <div className="hero-body on">
        <div className="skel skel-title" />
        <div className="skel skel-line" style={{ width: 260 }} />
        <div className="skel skel-line" style={{ width: '90%', marginTop: 'var(--sp-5)' }} />
        <div className="skel skel-line" style={{ width: '70%' }} />
        <div className="btns">
          <div className="skel skel-btn" />
          <div className="skel skel-btn" />
        </div>
      </div>
    </section>
  );
}
