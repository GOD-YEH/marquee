// Playback timeline. mpv reports the position a few times a second; drawing
// those raw values makes the bar step and stutter. Instead the position is
// extrapolated every animation frame from the last report (position + elapsed
// time × speed), gently corrected when a new report arrives, and written to
// the DOM directly (no React re-render per frame).
import { useEffect, useRef, useState } from 'react';
import type { OverlayState } from '../../electron/types';
import { cmd, fmt } from './bits';

export default function Timeline({ s, onScrub }: { s: OverlayState; onScrub: (v: boolean) => void }) {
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
    } else {
      L.anchorPos = est + drift * 0.25; // small drift: ease toward the truth
    }
    L.anchorAt = now;
    L.running = running;
  }, [s.position, s.paused, s.buffering, s.loading, s.duration, s.props.speed]);

  // Animation loop.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const L = live.current;
      const d = L.duration || 1;
      const pos = L.drag != null ? L.drag * d : estimate(performance.now());
      const frac = Math.min(1, pos / d);
      if (fillRef.current) fillRef.current.style.transform = `scaleX(${frac})`;
      if (knobRef.current) knobRef.current.style.left = `${frac * 100}%`;
      const whole = Math.floor(pos);
      if (whole !== L.lastShown) {
        L.lastShown = whole;
        if (curRef.current) curRef.current.textContent = fmt(pos);
        if (remRef.current) remRef.current.textContent = `-${fmt(Math.max(0, d - pos))}`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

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

  const d = s.duration || 1;
  const buffered = s.bufferedTo ? Math.min(1, s.bufferedTo / d) : 0;
  const tip = drag ?? hover;

  return (
    <div className="tl">
      <span className="tl-time" ref={curRef}>
        {fmt(s.position)}
      </span>
      <div
        ref={trackRef}
        className={`tl-hit ${drag != null ? 'dragging' : ''}`}
        onPointerMove={(e) => {
          const f = frac(e.clientX);
          setHover(f);
          if (live.current.drag != null) {
            live.current.drag = f;
            setDrag(f);
          }
        }}
        onPointerLeave={() => setHover(null)}
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          const f = frac(e.clientX);
          live.current.drag = f;
          setDrag(f);
          onScrub(true);
        }}
        onPointerUp={(e) => {
          if (live.current.drag != null) seekTo(frac(e.clientX));
          live.current.drag = null;
          setDrag(null);
          onScrub(false);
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
          <div className="g solid tl-tip" style={{ left: `${tip * 100}%` }}>
            {fmt(tip * d)}
          </div>
        )}
      </div>
      <span className="tl-time right" ref={remRef}>
        -{fmt(Math.max(0, s.duration - s.position))}
      </span>
    </div>
  );
}
