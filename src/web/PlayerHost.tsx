// Shows the web player over the app while a video plays: the <video> element,
// the subtitles, and the same player controls the desktop app draws in its
// overlay window (src/overlay). The app underneath is made inert meanwhile, so
// keys, clicks and screen readers only reach the player. Used by the web version
// and the Mac app, each with its own engine.
import { useEffect, useRef, useState } from 'react';
import type { OverlayState } from '../../electron/types';
import PlayerOverlay from '../overlay/PlayerOverlay';
import type { AssTrack, WebPlayer } from './player';
import { IS_MAC_APP } from '../platform';
import { cuesAt, type Cue } from './vtt';

/** How long closing keeps the player on screen to fade it away (web.css, player-out). */
const LEAVE_MS = 240;

/** `controls` false: the Mac app draws them in their own view over real Liquid Glass (electron/macControls.ts). */
export default function PlayerHost({ engine, controls = true }: { engine: WebPlayer; controls?: boolean }) {
  const [active, setActive] = useState(engine.active);
  // Still on screen: stays a moment after the player closes, while it fades away.
  const [shown, setShown] = useState(engine.active);
  useEffect(() => engine.onActive(setActive), [engine]);
  useEffect(() => {
    if (active) return setShown(true);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(() => setShown(false), reduced ? 0 : LEAVE_MS);
    return () => window.clearTimeout(t);
  }, [active]);
  return active || shown ? <Player engine={engine} controls={controls} leaving={!active} /> : null;
}

function Player({ engine, controls, leaving }: { engine: WebPlayer; controls: boolean; leaving: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = hostRef.current!;
    const video = videoRef.current!;
    const html = document.documentElement;
    const app = document.getElementById('root');
    const before = document.activeElement as HTMLElement | null;
    html.classList.add('player-open');
    app?.setAttribute('inert', '');
    app?.setAttribute('aria-hidden', 'true');
    host.focus();
    engine.attach(host, video, canvasRef.current ?? undefined);
    const onFs = () => engine.setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    onFs();
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      engine.detach(video);
      html.classList.remove('player-open');
      app?.removeAttribute('inert');
      app?.removeAttribute('aria-hidden');
      before?.focus?.();
    };
  }, []);

  return (
    <div
      ref={hostRef}
      className={['web-player', controls ? '' : 'native-controls', leaving ? 'leaving' : ''].filter(Boolean).join(' ')}
      role="dialog"
      aria-modal="true"
      aria-label="Video player"
      tabIndex={-1}
    >
      <video ref={videoRef} className="web-video" playsInline preload="auto" />
      <canvas ref={canvasRef} className="web-upscale" aria-hidden="true" />
      <Subtitles engine={engine} video={videoRef} />
      <AssSubtitles engine={engine} video={videoRef} />
      {controls ? <PlayerOverlay /> : <div className="wp-drag" />}
    </div>
  );
}

/**
 * Draws ASS/SSA subtitles with libass (JASSUB, WebAssembly), as mpv does on desktop: the file's own
 * styles, positions and effects, in the fonts attached to the video. A font that isn't attached
 * comes from this computer when the browser allows it (the Mac app does), else a built-in fallback.
 * Loaded only when such a track is chosen, so other videos don't pay for it.
 */
function AssSubtitles({ engine, video }: { engine: WebPlayer; video: React.RefObject<HTMLVideoElement> }) {
  useEffect(() => {
    let shown: AssTrack | null = null;
    let renderer: Promise<Jassub | null> = Promise.resolve(null);
    let raf = 0;
    const tick = () => {
      const v = video.current;
      if (v && engine.ass !== shown) {
        shown = engine.ass;
        const next = shown;
        renderer = renderer.then(async (old) => {
          await old?.destroy().catch(() => undefined);
          return next && engine.ass === next ? startAss(v, next) : null;
        });
      }
      const delay = Number(engine.getState().props['sub-delay']) || 0;
      renderer.then((r) => r && (r.timeOffset = -delay));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      renderer.then((r) => r?.destroy().catch(() => undefined));
    };
  }, [video]);
  return null;
}

type Jassub = import('jassub').default;

async function startAss(video: HTMLVideoElement, track: AssTrack): Promise<Jassub | null> {
  try {
    const [{ default: JASSUB }, urls] = await Promise.all([import('jassub'), import('./jassubUrls')]);
    const r = new JASSUB({
      video,
      subContent: track.content,
      fonts: track.fonts,
      ...urls.default,
      // Fonts the video doesn't carry: this computer's, when the browser allows it (the Mac app does).
      queryFonts: 'local',
      // CJK text in a font that isn't attached would otherwise draw as boxes: on a Mac, use the system's.
      ...(IS_MAC_APP ? { defaultFont: 'pingfang sc' } : {}),
    });
    await r.ready;
    return r;
  } catch (e) {
    console.error("Couldn't start the subtitle renderer", e);
    return null;
  }
}

// mpv sizes subtitles in pixels of a 720-line picture; these match resources/mpv/mpv.conf.
const MPV_FONT = 40;
/** The smallest subtitle size at 100%, in CSS pixels, so a phone held upright stays readable. */
const MIN_FONT = 16;
const MPV_MARGIN = 22;

/**
 * Draws the chosen text subtitle with the player's subtitle settings: size,
 * font, colour, bold/italic, outline, shadow, background, position and delay.
 * Lifts above the controls while they show, like mpv does on desktop.
 */
function Subtitles({ engine, video }: { engine: WebPlayer; video: React.RefObject<HTMLVideoElement> }) {
  const [s, setS] = useState<OverlayState>(engine.getState());
  const [shown, setShown] = useState<Cue[]>([]);
  const [view, setView] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [lift, setLift] = useState(0);
  const delayRef = useRef(0);
  delayRef.current = Number(s.props['sub-delay']) || 0;

  useEffect(() => engine.onState(setS), []);

  useEffect(() => {
    const onResize = () => setView({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    let raf = 0;
    let last: Cue[] = [];
    const tick = () => {
      const v = video.current;
      if (v) {
        const now = cuesAt(engine.cues, v.currentTime - delayRef.current);
        if (now.length !== last.length || now.some((c, i) => c !== last[i])) {
          last = now;
          setShown(now);
        }
        setLift((l) => (l === engine.subLift ? l : engine.subLift));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, [video]);

  if (!shown.length) return null;
  const p = s.props;
  // Sizes follow the window height, like mpv's, but no taller than a 16:9 picture: a phone held
  // upright shows the picture as a short band, and window-sized text would fill the screen.
  const unit = Math.min(view.h, (view.w * 9) / 16) / 720;
  const size = Math.max(MPV_FONT * unit, MIN_FONT) * (Number(p['sub-scale']) || 1);
  const outline = Number(p['sub-border-size']) * unit;
  const shadow = Number(p['sub-shadow-offset']) * unit;
  const box = p['sub-border-style'] === 'background-box' ? 'rgba(0, 0, 0, 0.55)' : p['sub-border-style'] === 'opaque-box' ? 'rgba(0, 0, 0, 0.85)' : '';
  const color = cssColor(String(p['sub-color']));
  const shadows = [
    !box && outline > 0 && outlineShadow(outline),
    !box && shadow > 0 && `${shadow}px ${shadow}px ${Math.max(1, shadow)}px rgba(0, 0, 0, 0.5)`,
  ]
    .filter(Boolean)
    .join(', ');
  const pos = Math.min(100, Math.max(0, Number(p['sub-pos']) || 100));
  const bottom = (100 - pos) + lift;

  return (
    <div className="web-subs" aria-live="off" style={{ bottom: `calc(${bottom}% + ${MPV_MARGIN * unit}px)` }}>
      {shown.map((c, ci) =>
        c.lines.map((line, li) => (
          <div
            key={`${ci}-${li}`}
            className="web-sub-line"
            style={{
              fontFamily: `"${p['sub-font']}", ${fallbackFonts}`,
              fontSize: `${size}px`,
              fontWeight: p['sub-bold'] || /semibold/i.test(String(p['sub-font'])) ? 600 : 400,
              fontStyle: p['sub-italic'] ? 'italic' : undefined,
              color,
              textShadow: shadows || undefined,
              background: box || undefined,
              padding: box ? `${0.08 * size}px ${0.3 * size}px` : undefined,
            }}
          >
            {line.map((span, si) => (
              <span key={si} style={{ fontWeight: span.b ? 700 : undefined, fontStyle: span.i ? 'italic' : undefined, textDecoration: span.u ? 'underline' : undefined }}>
                {span.text}
              </span>
            ))}
          </div>
        )),
      )}
    </div>
  );
}

const fallbackFonts = "'Segoe UI', -apple-system, BlinkMacSystemFont, system-ui, sans-serif";

/** mpv colours are #AARRGGBB or #RRGGBB; CSS wants #RRGGBBAA. */
function cssColor(c: string) {
  const hex = c.replace('#', '');
  if (hex.length === 8) return `#${hex.slice(2)}${hex.slice(0, 2)}`;
  if (hex.length === 6) return `#${hex}`;
  return '#ffffff';
}

/** A text outline made of shadows in eight directions (works in every browser, unlike -webkit-text-stroke on its own). */
function outlineShadow(w: number) {
  const out: string[] = [];
  for (let a = 0; a < 8; a++) {
    const r = (a * Math.PI) / 4;
    out.push(`${(Math.cos(r) * w).toFixed(2)}px ${(Math.sin(r) * w).toFixed(2)}px 0 #000`);
  }
  return out.join(', ');
}
