// Shared pieces for the player overlay: commands, formatting, the one slider
// used everywhere, and the glass sync that tells mpv where to blur.
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import type { GlassRect, OverlayCommand, TrackInfo } from '../../electron/types';

export const cmd = (c: OverlayCommand) => window.marquee.overlay.cmd(c);

export function fmt(sec: number) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

const LANGS: Record<string, string> = {
  eng: 'English', en: 'English', jpn: 'Japanese', ja: 'Japanese', spa: 'Spanish', es: 'Spanish', fre: 'French', fra: 'French', fr: 'French',
  ger: 'German', deu: 'German', de: 'German', ita: 'Italian', it: 'Italian', chi: 'Chinese', zho: 'Chinese', zh: 'Chinese', kor: 'Korean', ko: 'Korean',
  por: 'Portuguese', pt: 'Portuguese', rus: 'Russian', ru: 'Russian', hin: 'Hindi', ara: 'Arabic', dut: 'Dutch', nld: 'Dutch', swe: 'Swedish',
  nor: 'Norwegian', dan: 'Danish', fin: 'Finnish', pol: 'Polish', tur: 'Turkish', tha: 'Thai', vie: 'Vietnamese', ind: 'Indonesian', may: 'Malay', msa: 'Malay',
  heb: 'Hebrew', gre: 'Greek', ell: 'Greek', cze: 'Czech', ces: 'Czech', hun: 'Hungarian', ukr: 'Ukrainian', und: 'Unknown',
};

export function trackLabel(t: TrackInfo) {
  const lang = t.lang ? LANGS[t.lang.toLowerCase()] || t.lang.toUpperCase() : '';
  const codec = (t.codec || '').toUpperCase().replace('SUBRIP', 'SRT').replace('HDMV_PGS_SUBTITLE', 'PGS').replace('EAC3', 'DD+').replace('AC3', 'DD');
  const ch = t.channels ? (t.channels >= 8 ? '7.1' : t.channels >= 6 ? '5.1' : t.channels === 2 ? 'Stereo' : `${t.channels}ch`) : '';
  const main = lang || t.title || `Track ${t.id}`;
  const fileName = /^[\w\-. ]+\.(srt|ass|ssa|vtt|sub|sup|idx|smi|txt)$/i.test(t.title || '');
  const title = t.title && t.title !== main && !fileName ? t.title : '';
  const has = (w: string) => !!w && title.toLowerCase().includes(w.toLowerCase());
  const tech = [codec, ch].filter((w) => w && !has(w)).join(' ');
  const extra = [title, tech, t.forced && !has('forced') ? 'Forced' : '', t.external && !has('external') ? 'External' : ''];
  return { main, extra: extra.filter(Boolean).join(' · ') };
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

/** How long after a change the glass is followed every frame: longer than anything takes to move. */
const GLASS_SETTLES_MS = 700;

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
    const tick = () => {
      const el = root.current;
      if (el) {
        const rects: GlassRect[] = [];
        for (const g of Array.from(el.querySelectorAll<HTMLElement>('[data-glass]'))) {
          if (rects.length >= 4) break;
          const b = g.getBoundingClientRect();
          if (b.width < 1 || b.height < 1) continue;
          let a = 1;
          for (let n: HTMLElement | null = g; n && n !== el.parentElement; n = n.parentElement) {
            a *= parseFloat(getComputedStyle(n).opacity || '1');
          }
          if (a < 0.02) continue;
          const r = Math.min(parseFloat(getComputedStyle(g).borderTopLeftRadius) || 0, b.width / 2, b.height / 2);
          rects.push({ x: b.left, y: b.top, w: b.width, h: b.height, r, a: Math.round(a * 50) / 50, ...(g.dataset.glass === 'panel' ? { panel: true } : {}) });
        }
        const key = JSON.stringify(rects);
        if (key !== last) {
          last = key;
          window.marquee.overlay.glass({ dpr: window.devicePixelRatio, rects });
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
      window.marquee.overlay.glass({ dpr: window.devicePixelRatio, rects: [] });
    };
  }, [root, enabled]);
}
