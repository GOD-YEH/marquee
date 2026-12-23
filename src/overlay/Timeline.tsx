// Playback timeline. mpv reports the position a few times a second; drawing
// those raw values makes the bar step and stutter. Instead the position is
// extrapolated every animation frame from the last report (position + elapsed
// time × speed), gently corrected when a new report arrives, and written to
// the DOM directly (no React re-render per frame).
//
// When the server has made trickplay thumbnails, pointing at the bar or
// dragging the knob shows a picture of that moment above the time.
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { chapterAt } from '../../electron/playerInfo';
import type { OverlayState, TrickplayView } from '../../electron/types';
import { reducedMotion } from '../motion';
import { cmd, fmt } from './bits';

/** Width of the scrubbing preview on screen, in CSS pixels. */
const PREVIEW_W = 200;
/** How long the bar takes to where a jump lands (10 s, a chapter). */
const GLIDE_MS = 240;

/** Which thumbnail shows time `t` (seconds): its sheet, and its column and row in that sheet. */
export function thumbAt(tp: TrickplayView, t: number) {
  const i = Math.min(tp.count - 1, Math.max(0, Math.floor((t * 1000) / tp.interval)));
  const perSheet = tp.cols * tp.rows;
  const k = i % perSheet;
  return { sheet: Math.floor(i / perSheet), col: k % tp.cols, row: Math.floor(k / tp.cols) };
}

/**
 * Loads thumbnail sheets as they're needed and gives each one's pixel size once it
 * has loaded. (A server may make the last sheet smaller, so sizes are measured.)
 */
function useSheet(url: string | undefined, sheet: number | undefined) {
  const [sizes, setSizes] = useState<Record<string, { w: number; h: number }>>({});
  const started = useRef(new Set<string>());
  const src = url && sheet != null ? url.replace('{sheet}', String(sheet)) : undefined;
  useEffect(() => {
    if (!src || started.current.has(src)) return;
    started.current.add(src);
    const img = new Image();
    img.onload = () => setSizes((m) => ({ ...m, [src]: { w: img.naturalWidth, h: img.naturalHeight } }));
    // Try again on a later hover if it failed (server busy, network blip).
    img.onerror = () => setTimeout(() => started.current.delete(src), 5000);
    img.src = src;
  }, [src]);
  // A new video: forget the old one's sheets.
  useEffect(() => {
    started.current = new Set();
    setSizes({});
  }, [url]);
  return src && sizes[src] ? { src, ...sizes[src] } : undefined;
}

/** Moving through the video from outside the bar: a finger dragged over the picture (touch.ts). Times are in seconds. */
export interface Scrub {
  now(): number;
  to(t: number): void;
  /** `go`: to where it was moved, rather than back to where the video is. */
  end(go: boolean): void;
}

/** `visible`: whether the controls are showing; while they aren't, the bar doesn't follow the video. */
export default function Timeline({ s, visible, onScrub, scrub }: { s: OverlayState; visible: boolean; onScrub: (v: boolean) => void; scrub: Ref<Scrub> }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const curRef = useRef<HTMLSpanElement>(null);
  const remRef = useRef<HTMLSpanElement>(null);

  // Live values read by the animation loop.
  const live = useRef({
    anchorPos: s.position,
    anchorAt: performance.now(),
    duration: s.duration,
    running: false,
    speed: 1,
    drag: null as number | null,
    hold: { until: 0, target: 0 },
    lastShown: -1,
    /** Where the bar is, and where it set off from to a place it was sent to by a button or a key. */
    at: s.position,
    from: null as { at: number; since: number } | null,
  });
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);

  const estimate = (now: number) => {
    const L = live.current;
    const t = L.running ? L.anchorPos + ((now - L.anchorAt) / 1000) * L.speed : L.anchorPos;
    return Math.min(Math.max(0, t), L.duration || t);
  };

  // Fold each new report from mpv into the estimate.
  useEffect(() => {
    const L = live.current;
    const now = performance.now();
    const running = !s.paused && !s.buffering && !s.loading;
    L.duration = s.duration;
    L.speed = s.props.speed || 1;
    // Right after a seek, ignore stale reports from before the jump.
    if (now < L.hold.until && Math.abs(s.position - L.hold.target) > 1.5) return;
    const est = estimate(now);
    const drift = s.position - est;
    if (!L.running || !running || Math.abs(drift) > 0.75) {
      L.anchorPos = s.position; // pause/seek/stall: snap
      if (Math.abs(drift) > 0.75 && !reducedMotion()) L.from = { at: L.at, since: now };
    } else {
      L.anchorPos = est + drift * 0.25; // small drift: ease toward the truth
    }
    L.anchorAt = now;
    L.running = running;
  }, [s.position, s.paused, s.buffering, s.loading, s.duration, s.props.speed]);

  /** Whether something draws it every frame, and the next frame when nothing does. */
  const loop = useRef(false);
  const frame = useRef(0);
  const draw = () => {
    const L = live.current;
    const d = L.duration || 1;
    const now = performance.now();
    const pos = L.drag != null ? L.drag * d : estimate(now);
    const way = L.from && L.drag == null ? (now - L.from.since) / GLIDE_MS : 1;
    if (way >= 1) L.from = null;
    L.at = L.from ? pos + (L.from.at - pos) * (1 - way) ** 3 : pos;
    const frac = Math.min(1, L.at / d);
    if (fillRef.current) fillRef.current.style.transform = `scaleX(${frac})`;
    if (knobRef.current) knobRef.current.style.left = `${frac * 100}%`;
    const whole = Math.floor(pos);
    if (whole !== L.lastShown) {
      L.lastShown = whole;
      if (curRef.current) curRef.current.textContent = fmt(pos);
      if (remRef.current) remRef.current.textContent = `-${fmt(Math.max(0, d - pos))}`;
    }
    // Paused, nothing else draws the rest of the way.
    cancelAnimationFrame(frame.current);
    if (L.from && !loop.current) frame.current = requestAnimationFrame(draw);
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  // Every frame while the video runs and the bar is showing; otherwise once per change.
  const running = !s.paused && !s.buffering && !s.loading;
  useEffect(() => {
    if (!visible || !running) return;
    loop.current = true;
    let raf = requestAnimationFrame(function tick() {
      draw();
      raf = requestAnimationFrame(tick);
    });
    return () => {
      loop.current = false;
      cancelAnimationFrame(raf);
    };
  }, [visible, running]);
  useEffect(draw);
  useLayoutEffect(draw, []); // in the first picture of it too

  const frac = (x: number) => {
    const r = trackRef.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (x - r.left) / r.width));
  };
  const seekTo = (f: number) => {
    const L = live.current;
    const t = f * (L.duration || 0);
    cmd({ type: 'seek', to: t });
    L.anchorPos = t;
    L.anchorAt = performance.now();
    L.hold = { until: performance.now() + 1500, target: t };
    L.lastShown = -1;
  };

  const dragTo = (f: number) => {
    live.current.drag = f;
    setDrag(f);
  };
  const endDrag = (go: boolean) => {
    const L = live.current;
    if (go && L.drag != null) seekTo(L.drag);
    L.drag = null;
    L.lastShown = -1;
    setDrag(null);
    onScrub(false);
  };
  useImperativeHandle(scrub, () => ({
    now: () => estimate(performance.now()),
    to: (t) => {
      dragTo(Math.min(1, Math.max(0, t / (live.current.duration || 1))));
      onScrub(true);
    },
    end: endDrag,
  }));

  const d = s.duration || 1;
  const buffered = s.bufferedTo ? Math.min(1, s.bufferedTo / d) : 0;
  const tip = drag ?? hover;

  // Scrubbing preview: the thumbnail for the time under the pointer, once its sheet has loaded.
  const tp = s.trickplay;
  const thumb = tp && tip != null && s.duration > 0 ? thumbAt(tp, tip * d) : undefined;
  const sheet = useSheet(tp?.url, thumb?.sheet);
  const preview = tp && thumb && sheet ? { tp, thumb, sheet, scale: PREVIEW_W / tp.width } : undefined;
  // The chapter under the pointer, when the video names them.
  const chapter = tip != null ? chapterAt(s, tip * d) : undefined;
  // Keep a preview inside the bar at both ends.
  let tipLeft = `${(tip ?? 0) * 100}%`;
  if (preview && tip != null && trackRef.current) {
    const w = trackRef.current.clientWidth;
    const half = PREVIEW_W / 2 + 4;
    tipLeft = `${Math.min(Math.max(tip * w, half), Math.max(half, w - half))}px`;
  }

  return (
    <div className="tl">
      {/* Both times are written by `draw`, which knows about a drag. */}
      <span className="tl-time" ref={curRef} />
      <div
        ref={trackRef}
        className={`tl-hit ${drag != null ? 'dragging' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.floor(s.duration)}
        aria-valuenow={Math.floor(s.position)}
        aria-valuetext={`${fmt(s.position)} of ${fmt(s.duration)}`}
        // The arrow keys seek through the player's own shortcuts; Home goes back to the start.
        onKeyDown={(e) => {
          if (e.key !== 'Home') return;
          e.preventDefault();
          e.stopPropagation();
          seekTo(0);
        }}
        // A click doesn't take keyboard focus, like the sliders (bits.tsx).
        onMouseDown={(e) => e.preventDefault()}
        onPointerMove={(e) => {
          const f = frac(e.clientX);
          setHover(f);
          if (live.current.drag != null) dragTo(f);
        }}
        onPointerLeave={() => setHover(null)}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          dragTo(frac(e.clientX));
          onScrub(true);
        }}
        onPointerUp={(e) => {
          if (live.current.drag != null) live.current.drag = frac(e.clientX);
          endDrag(true);
        }}
        // The system took the finger over (a notification, a gesture): the video stays where it was.
        onPointerCancel={() => {
          setHover(null);
          endDrag(false);
        }}
      >
        <div className="tl-track">
          <div className="tl-buf" style={{ transform: `scaleX(${buffered})` }} />
          <div className="tl-fill" ref={fillRef} />
          {s.chapters.map((c) => (
            <div key={c} className="tl-chap" style={{ left: `${(c / d) * 100}%` }} />
          ))}
        </div>
        <div className="tl-knob" ref={knobRef} />
        {tip != null && (
          <div className={`g solid tl-tip ${preview || chapter ? 'has-more' : ''}`} style={{ left: tipLeft }}>
            {preview && (
              <div
                className="tl-thumb"
                style={{
                  width: PREVIEW_W,
                  height: Math.round(preview.tp.height * preview.scale),
                  backgroundImage: `url("${preview.sheet.src}")`,
                  backgroundSize: `${preview.sheet.w * preview.scale}px ${preview.sheet.h * preview.scale}px`,
                  backgroundPosition: `${-preview.thumb.col * preview.tp.width * preview.scale}px ${-preview.thumb.row * preview.tp.height * preview.scale}px`,
                }}
              />
            )}
            {chapter && <div className="tl-chapter">{chapter}</div>}
            {fmt(tip * d)}
          </div>
        )}
      </div>
      <span className="tl-time right" ref={remRef} />
    </div>
  );
}
