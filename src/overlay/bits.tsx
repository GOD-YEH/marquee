// Shared pieces for the player overlay: commands, formatting, the one slider
// used everywhere, and the glass sync that tells mpv where to blur.
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import type { GlassRect, OverlayCommand } from '../../electron/types';

export const cmd = (c: OverlayCommand) => window.marquee.overlay.cmd(c);

export function fmt(sec: number) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * The one slider style used for volume and every setting: 4px track, white fill,
 * 12px knob. `origin` draws the fill from a centre point (for ± adjustments);
 * double-click resets. With keyboard focus, the arrow keys move it a step (a
 * twentieth of the range when there are no steps), Page Up/Down ten steps, and
 * Home/End to the ends.
 */
export function Slider({
  value,
  min,
  max,
  step = 0,
  origin,
  onChange,
  onReset,
  className = '',
  label,
  valueText,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  origin?: number;
  onChange: (v: number) => void;
  onReset?: () => void;
  className?: string;
  /** What it adjusts ("Volume"), for screen readers. */
  label: string;
  /** The value in words ("45%"), for screen readers. */
  valueText?: (v: number) => string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const v = drag ?? value;
  const f = clamp01((v - min) / (max - min));
  const o = origin != null ? clamp01((origin - min) / (max - min)) : 0;
  const pick = (x: number) => {
    const r = ref.current!.getBoundingClientRect();
    let t = min + clamp01((x - r.left) / r.width) * (max - min);
    if (step) t = Math.round(t / step) * step;
    t = Math.round(t * 1000) / 1000;
    setDrag(t);
    onChange(t);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const unit = step || (max - min) / 20;
    const by: Record<string, number> = { ArrowRight: unit, ArrowUp: unit, ArrowLeft: -unit, ArrowDown: -unit, PageUp: unit * 10, PageDown: -unit * 10 };
    let t: number;
    if (e.key === 'Home') t = min;
    else if (e.key === 'End') t = max;
    else if (Object.hasOwn(by, e.key)) t = value + by[e.key];
    else return;
    // The player's shortcuts use these keys too (seek, volume); a focused slider takes them.
    e.preventDefault();
    e.stopPropagation();
    if (step) t = Math.round(t / step) * step;
    t = Math.min(max, Math.max(min, Math.round(t * 1000) / 1000));
    if (t !== value) onChange(t);
  };
  return (
    <div
      ref={ref}
      className={`sl ${drag != null ? 'dragging' : ''} ${className}`}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={v}
      aria-valuetext={valueText?.(v)}
      onKeyDown={onKeyDown}
      // A click doesn't take keyboard focus, so the arrow keys keep seeking afterwards.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        pick(e.clientX);
      }}
      onPointerMove={(e) => drag != null && pick(e.clientX)}
      onPointerUp={() => setDrag(null)}
      onPointerCancel={() => setDrag(null)}
      onDoubleClick={onReset}
    >
      <div className="sl-track">
        <div className="sl-fill" style={{ left: `${Math.min(f, o) * 100}%`, width: `${Math.abs(f - o) * 100}%` }} />
      </div>
      <div className="sl-knob" style={{ left: `${f * 100}%` }} />
    </div>
  );
}

/** Where one of the controls is in the window once it has come to rest, whatever moves it now. */
export function restsAt(el: HTMLElement) {
  let [left, top] = [0, 0];
  for (let n: HTMLElement | null = el; n && !n.classList.contains('ov'); n = n.offsetParent as HTMLElement | null) {
    left += n.offsetLeft;
    top += n.offsetTop;
  }
  return { left, top };
}

/** Whether the window is like that now, as in a stylesheet. */
export function useMedia(query: string) {
  const [is, setIs] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const list = matchMedia(query);
    const look = () => setIs(list.matches);
    look();
    list.addEventListener('change', look);
    return () => list.removeEventListener('change', look);
  }, [query]);
  return is;
}

/** How long after a change the glass is followed every frame: longer than anything takes to move. */
const GLASS_SETTLES_MS = 700;
/** mpv's shader has room for this many pieces of glass (marquee-glass.glsl). */
const MOST_GLASS = 4;

/**
 * Report where the [data-glass] elements are (and how opaque they currently are, so fades match) so
 * mpv can blur the video behind them, or the Mac app can place its glass. Looks every frame while
 * something is moving, and not at all in between. Only sends when something changed.
 */
export function useGlassSync(root: RefObject<HTMLElement>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let raf = 0;
    let last = '';
    let until = 0;
    const say = (rects: GlassRect[]) => window.marquee.overlay.glass({ dpr: window.devicePixelRatio, rects, wide: window.innerWidth, high: window.innerHeight });
    const tick = () => {
      const el = root.current;
      if (el) {
        const rects: GlassRect[] = [];
        let all = Array.from(el.querySelectorAll<HTMLElement>('[data-glass]'));
        if (all.length > MOST_GLASS) all = all.filter((g) => !g.closest('.leaving'));
        for (const g of all.slice(0, MOST_GLASS)) {
          const b = g.getBoundingClientRect();
          if (b.width < 1 || b.height < 1) continue;
          let a = 1;
          for (let n: HTMLElement | null = g; n && n !== el.parentElement; n = n.parentElement) {
            a *= parseFloat(getComputedStyle(n).opacity || '1');
          }
          const look = getComputedStyle(g);
          if (a < 0.02 || look.visibility === 'hidden') continue;
          const r = Math.min(parseFloat(look.borderTopLeftRadius) || 0, b.width / 2, b.height / 2);
          rects.push({ x: b.left, y: b.top, w: b.width, h: b.height, r, a: Math.round(a * 50) / 50, ...(g.dataset.glass === 'panel' ? { panel: true } : {}) });
        }
        const key = JSON.stringify(rects);
        if (key !== last) {
          last = key;
          say(rects);
        }
      }
      raf = performance.now() < until ? requestAnimationFrame(tick) : 0;
    };
    const wake = () => {
      until = performance.now() + GLASS_SETTLES_MS;
      if (!raf) raf = requestAnimationFrame(tick);
    };
    wake();
    // Controls coming, going and changing class; the clock on the seek bar ticks without moving anything.
    const changes = new MutationObserver((list) => {
      if (list.some((m) => !(m.target as Element).closest?.('.tl'))) wake();
    });
    const watched = root.current;
    if (watched) changes.observe(watched, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    watched?.addEventListener('transitionrun', wake);
    watched?.addEventListener('animationstart', wake);
    window.addEventListener('resize', wake);
    return () => {
      cancelAnimationFrame(raf);
      changes.disconnect();
      watched?.removeEventListener('transitionrun', wake);
      watched?.removeEventListener('animationstart', wake);
      window.removeEventListener('resize', wake);
      say([]);
    };
  }, [root, enabled]);
}
