// Playback timeline. mpv reports the position a few times a second; drawing
// those raw values makes the bar step and stutter. Instead the position is
// extrapolated every animation frame from the last report (position + elapsed
// time × speed), gently corrected when a new report arrives, and written to
// the DOM directly (no React re-render per frame).
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import type { OverlayState } from '../../electron/types';
import { motionToken, reducedMotion } from '../motion';
import { cmd, fmt } from './bits';
import Preview from './Preview';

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
    hold: { until: 0, target: 0, from: 0 },
    lastShown: -1,
    /** Where the bar is, and where it set off from to a place it was sent to by a button or a key. */
    at: s.position,
    from: null as { at: number; since: number } | null,
  });
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  /** Where it was let go of. A pointer that rests there has nothing more to ask, so the preview goes until it moves on. */
  const letGo = useRef<number | null>(null);

  // The preview is right where the lines are, and shows another moment: they step aside meanwhile. A click is over
  // sooner than that, and so is a pointer on its way to a button.
  const previews = visible && (drag ?? hover) !== null;
  useEffect(() => {
    if (!previews) return;
    const wait = window.setTimeout(() => cmd({ type: 'sub-hide', on: true }), 150);
    return () => {
      clearTimeout(wait);
      cmd({ type: 'sub-hide', on: false });
    };
  }, [previews]);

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
    // Right after a seek, ignore stale reports from before the jump. It may end a little before the place that was picked,
    // where the video can go on at once.
    const { target, from } = L.hold;
    const short = s.position < target && target - s.position < 13 && !(s.position > from - 0.5 && s.position < from + 1.5);
    if (now < L.hold.until && Math.abs(s.position - target) > 1.5 && !short) return;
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
    const way = L.from && L.drag == null ? (now - L.from.since) / motionToken('--t-base') : 1;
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
    const from = estimate(performance.now());
    cmd({ type: 'seek', to: t });
    L.anchorPos = t;
    L.anchorAt = performance.now();
    L.hold = { until: performance.now() + 1500, target: t, from };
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
          if (letGo.current !== null && Math.abs(e.clientX - letGo.current) < 4) return;
          letGo.current = null;
          const f = frac(e.clientX);
          setHover(f);
          if (live.current.drag != null) dragTo(f);
        }}
        onPointerLeave={() => {
          letGo.current = null;
          setHover(null);
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          letGo.current = null;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          dragTo(frac(e.clientX));
          onScrub(true);
        }}
        onPointerUp={(e) => {
          if (live.current.drag != null) live.current.drag = frac(e.clientX);
          endDrag(true);
          letGo.current = e.clientX;
          setHover(null);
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
        <Preview s={s} at={drag ?? hover} track={trackRef} />
      </div>
      <span className="tl-time right" ref={remRef} />
    </div>
  );
}
