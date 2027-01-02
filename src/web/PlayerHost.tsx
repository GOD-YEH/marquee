// Shows the web player over the app while a video plays: the <video> element,
// the subtitles, and the same player controls the desktop app draws in its
// overlay window (src/overlay). The app underneath is made inert meanwhile, so
// keys, clicks and screen readers only reach the player. Used by the web version
// and the Mac app, each with its own engine.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { OverlayState, PlayerProps } from '../../electron/types';
import Curtain from '../overlay/Curtain';
import PlayerOverlay from '../overlay/PlayerOverlay';
import { restsAt } from '../overlay/bits';
import { motionToken, reducedMotion, useExit } from '../motion';
import { NO_FONT } from './assLift';
import type { Added } from './assWorker';
import type { WebPlayer } from './player';
import type { AssTrack } from './subtitles';
import { IS_MAC_APP } from '../platform';
import { cuesAt, type Cue, type Span } from './vtt';

/** `controls` false: the Mac app draws them in their own view over real Liquid Glass (electron/macControls.ts). */
export default function PlayerHost({ engine, controls = true }: { engine: WebPlayer; controls?: boolean }) {
  const [active, setActive] = useState(engine.active);
  useEffect(() => engine.onActive(setActive), [engine]);
  const { shown, leaving } = useExit(active || undefined, '--t-base');
  return shown ? <Player engine={engine} controls={controls} leaving={leaving} /> : null;
}

function Player({ engine, controls, leaving }: { engine: WebPlayer; controls: boolean; leaving: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stillRef = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<OverlayState>(() => engine.getState());
  useEffect(() => engine.onState(setState), [engine]);
  usePictureRoom(hostRef, videoRef, Number(state.props.panscan) > 0);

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
    engine.attach(host, video, canvasRef.current ?? undefined, stillRef.current ?? undefined);
    const onFs = () => engine.pageFullscreen();
    document.addEventListener('fullscreenchange', onFs);
    onFs();
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      engine.detach(video);
      html.classList.remove('player-open');
      app?.removeAttribute('inert');
      app?.removeAttribute('aria-hidden');
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  // Once it's all there it covers the page, which then needn't be drawn (web.css). It would be otherwise, all of it, each
  // time the window changes its size, and the picture would have to wait for that.
  useLayoutEffect(() => {
    if (leaving) return;
    let here = true;
    const { classList } = document.documentElement;
    void Promise.allSettled(hostRef.current!.getAnimations().map((a) => a.finished)).then(() => here && classList.add('player-covers'));
    return () => {
      here = false;
      classList.remove('player-covers');
    };
  }, [leaving]);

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
      <canvas ref={stillRef} className="web-still" aria-hidden="true" />
      <Curtain s={state} />
      <Subtitles engine={engine} video={videoRef} props={state.props} />
      <AssSubtitles engine={engine} video={videoRef} delay={Number(state.props['sub-delay']) || 0} />
      {!controls && <div className="wp-top" />}
      {IS_MAC_APP && !state.fullscreen && <div className="wp-drag" />}
      {controls && <PlayerOverlay />}
    </div>
  );
}

/** Where the picture goes on a device held upright while the sheet is open: this far under the top line. */
const UNDER_HEAD = 8;

/**
 * On a phone or tablet held upright the sheet takes the lower part of the screen, and the picture, with its lines,
 * moves up to just under Close and the title (web.css), so a subtitle style can be judged while it's
 * chosen. This says how far it can go (`--up`), and how much room it needs (`--picture-h`, overlay.css).
 */
function usePictureRoom(host: React.RefObject<HTMLElement>, video: React.RefObject<HTMLVideoElement>, fills: boolean) {
  useEffect(() => {
    const v = video.current!;
    const measure = () => {
      const [w, h] = [window.innerWidth, window.innerHeight];
      const picture = !fills && v.videoWidth ? Math.min(h, (w * v.videoHeight) / v.videoWidth) : h;
      const head = host.current?.querySelector<HTMLElement>('.ov-head');
      const up = Math.max(0, (h - picture) / 2 - (head ? restsAt(head).top + head.offsetHeight : 0) - UNDER_HEAD);
      host.current?.style.setProperty('--up', `${Math.round(up)}px`);
      host.current?.style.setProperty('--picture-h', `${Math.round(up ? picture : h * 0.4)}px`);
    };
    measure();
    window.addEventListener('resize', measure);
    v.addEventListener('resize', measure); // the video's own size: another video, or another version of it
    return () => {
      window.removeEventListener('resize', measure);
      v.removeEventListener('resize', measure);
    };
  }, [host, video, fills]);
}

/**
 * Draws ASS/SSA subtitles with libass (JASSUB, WebAssembly), as mpv does on desktop: the file's own
 * styles, positions and effects, in the fonts attached to the video. A font that isn't attached
 * comes from this computer when the browser allows it (the Mac app does), else a built-in fallback.
 * Loaded only when such a track is chosen, so other videos don't pay for it. While the controls
 * show, the lowest lines move clear of them (assWorker.ts).
 */
function AssSubtitles({ engine, video, delay }: { engine: WebPlayer; video: React.RefObject<HTMLVideoElement>; delay: number }) {
  const renderer = useRef<Promise<Jassub | null>>(Promise.resolve(null));
  const delayRef = useRef(delay);
  delayRef.current = delay;

  useEffect(() => {
    let shown: AssTrack | null = null;
    /** How many of its lines the renderer has. */
    let given = 0;
    /** Swaps the renderer for one with the track chosen now, once the one before it is gone. */
    const change = (track: AssTrack | null) => {
      if (track === shown) return;
      shown = track;
      renderer.current = renderer.current.then(async (old) => {
        await old?.destroy().catch(() => undefined);
        const v = video.current;
        given = 0;
        return track && v && shown === track ? startAss(v, track, -delayRef.current, () => engine.plainSubtitles(track)) : null;
      });
      lift(0);
    };
    /** Gives it the lines that have come since. They're read out of the video as it plays (subtitles.ts). */
    const feed = (track: AssTrack | null) =>
      renderer.current.then((r) => {
        const v = video.current;
        if (!r || !v || !track || track !== shown) return;
        const more = track.lines.slice(given);
        given += more.length;
        if (more.length) void (r.renderer as unknown as Added).addLines(more);
        // It draws with each picture of the video. Paused, there's none to come.
        const now = { mediaTime: v.currentTime, width: v.videoWidth, height: v.videoHeight } as VideoFrameCallbackMetadata;
        if (v.paused && now.width) r.manualRender(now).catch(() => undefined);
      });
    /** Moves the lines to where the controls want them, over `ms`. */
    const lift = (ms: number) =>
      renderer.current.then((r) => {
        const v = video.current;
        if (!r || !v?.videoWidth) return;
        // The black bar under the picture is room already.
        const picture = Math.min(v.clientHeight, (v.clientWidth * v.videoHeight) / v.videoWidth);
        const up = (v.clientHeight * engine.subLift) / 100 - (v.clientHeight - picture) / 2;
        void (r.renderer as unknown as Added).liftLines(Math.max(0, up / picture), reducedMotion() ? 0 : ms);
      });
    change(engine.ass);
    feed(engine.ass);
    const off = engine.onSubtitles(() => {
      change(engine.ass);
      feed(engine.ass);
      lift(motionToken('--t-slow')); // as the text subtitles move
    });
    const resized = () => lift(0);
    window.addEventListener('resize', resized);
    return () => {
      off();
      window.removeEventListener('resize', resized);
      change(null);
    };
  }, [engine, video]);

  useEffect(() => {
    renderer.current.then((r) => {
      if (!r || r.timeOffset === -delay) return;
      r.timeOffset = -delay;
      // Paused, nothing else would draw it again.
      if (video.current?.paused) r.resize(true).catch(() => undefined);
    });
  }, [delay, video]);
  return null;
}

type Jassub = import('jassub').default;

const sized = (v: HTMLVideoElement) => new Promise((r) => (v.videoWidth ? r(0) : v.addEventListener('resize', r, { once: true })));

async function startAss(video: HTMLVideoElement, track: AssTrack, timeOffset: number, noFont: () => void): Promise<Jassub | null> {
  try {
    // It's chosen before the video opens, whose size it needs.
    const [{ default: JASSUB }, urls] = await Promise.all([import('jassub'), import('./jassubUrls'), sized(video)]);
    const r = new JASSUB({
      video,
      subContent: track.content,
      fonts: track.fonts,
      timeOffset,
      ...urls.default,
      // Fonts the video doesn't carry: this computer's, when the browser allows it (the Mac app does).
      queryFonts: 'local',
      // CJK text in a font that isn't attached would otherwise draw as boxes: on a Mac, use the system's.
      ...(IS_MAC_APP ? { defaultFont: 'pingfang sc' } : {}),
    });
    r._worker.addEventListener('message', (e) => e.data === NO_FONT && noFont());
    await r.ready;
    return r;
  } catch (e) {
    console.error('Couldn’t start the subtitle renderer', e);
    return null;
  }
}

// mpv sizes subtitles in pixels of a 720-line picture; these match resources/mpv/mpv.conf.
const MPV_FONT = 40;
/** The smallest subtitle size at 100%, in CSS pixels, so a phone held upright stays readable. */
const MIN_FONT = 16;
const MPV_MARGIN = 22;
/** This much of the window's height black under the picture makes it a tall one (see Subtitles). */
const TALL = 0.2;
/** And in one that's taller than it's wide, where the picture may move up for the sheet, any more than a film's own bars. */
const UPRIGHT = 0.08;

/**
 * Draws the chosen text subtitle with the player's subtitle settings: size, font, colour,
 * bold/italic, outline, shadow, background, position and delay. Lifts above the controls while they
 * show, like mpv does on desktop. Lines the file puts at the top or in the middle go there, the ones
 * at the top below the title while that shows.
 */
function Subtitles({ engine, video, props: p }: { engine: WebPlayer; video: React.RefObject<HTMLVideoElement>; props: PlayerProps }) {
  const [shown, setShown] = useState<Cue[]>([]);
  const [view, setView] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [lift, setLift] = useState(engine.subLift);
  const [under, setUnder] = useState(engine.subTop);
  const delay = Number(p['sub-delay']) || 0;
  const delayRef = useRef(delay);
  delayRef.current = delay;
  const look = useRef(() => undefined as void);

  useEffect(() => {
    const v = video.current!;
    let raf = 0;
    let last: Cue[] = [];
    const tick = () => {
      // While a stream opens the element isn't at the right place yet. What was there stays as long as its track does.
      const now = engine.finding ? last.filter((c) => engine.cues.includes(c)) : cuesAt(engine.cues, v.currentTime - delayRef.current);
      if (now.length !== last.length || now.some((c, i) => c !== last[i])) {
        last = now;
        setShown(now);
      }
      // Every frame while the video runs and has subtitles; otherwise only when something changes.
      raf = engine.cues.length && !v.paused && !v.ended ? requestAnimationFrame(tick) : 0;
    };
    const wake = () => {
      cancelAnimationFrame(raf);
      tick();
    };
    look.current = wake;
    const changed = () => {
      setLift(engine.subLift);
      setUnder(engine.subTop);
      wake();
    };
    const off = engine.onSubtitles(changed);
    for (const e of ['play', 'pause', 'seeking', 'seeked']) v.addEventListener(e, wake);
    const onResize = () => setView({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    changed();
    return () => {
      cancelAnimationFrame(raf);
      off();
      for (const e of ['play', 'pause', 'seeking', 'seeked']) v.removeEventListener(e, wake);
      window.removeEventListener('resize', onResize);
    };
  }, [engine, video]);
  useEffect(() => look.current(), [delay]);

  if (!shown.length) return null;
  // Sizes follow the window height, like mpv's, but no taller than a 16:9 picture: a phone held
  // upright shows the picture as a short band, and window-sized text would fill the screen.
  const unit = Math.min(view.h, (view.w * 9) / 16) / 720;
  const size = Math.max(MPV_FONT * unit, MIN_FONT) * (Number(p['sub-scale']) || 1);
  const outline = Number(p['sub-border-size']) * unit;
  const shadow = Number(p['sub-shadow-offset']) * unit;
  const box = p['sub-border-style'] === 'background-box' ? 'rgba(0, 0, 0, 0.55)' : p['sub-border-style'] === 'opaque-box' ? 'rgba(0, 0, 0, 0.85)' : '';
  const color = cssColor(String(p['sub-color']));
  const pos = Math.min(100, Math.max(0, Number(p['sub-pos']) || 100));
  const margin = MPV_MARGIN * unit;
  // Far more black under the picture than a film's own bars (a phone held upright): the lines stay
  // with the picture there, as the styled ones do, and don't go to the bottom of the window.
  const { videoWidth = 0, videoHeight = 0 } = video.current ?? {};
  const black = videoWidth && !(Number(p.panscan) > 0) ? (view.h - Math.min(view.h, (view.w * videoHeight) / videoWidth)) / 2 : 0;
  const low = black > view.h * (view.h > view.w ? UPRIGHT : TALL) ? black : 0;
  // Up from there by the Position setting, and further only as much as it takes to clear the controls.
  const up = Math.max(low + ((view.h - 2 * low) * (100 - pos)) / 100, (view.h * lift) / 100);
  const places: [Cue['at'], React.CSSProperties][] = [
    ['top', { top: Math.max(low + margin, (view.h * under) / 100) }],
    ['middle', { top: '50%', transform: 'translateY(-50%)' }],
    [undefined, { bottom: up + margin }],
  ];

  return (
    <>
      {places.map(([at, style]) => {
        const lines = shown.filter((c) => c.at === at).flatMap((c) => c.lines);
        return lines.length ? (
          <div key={at ?? 'bottom'} className="web-subs" aria-live="off" style={style}>
            {lines.map((line, li) => (
              <SubtitleLine
                key={li}
                spans={line}
                outline={box ? 0 : outline}
                style={{
                  fontFamily: `"${p['sub-font']}", ${fallbackFonts}`,
                  fontSize: `${size}px`,
                  fontWeight: p['sub-bold'] || /semibold/i.test(String(p['sub-font'])) ? 600 : 400,
                  fontStyle: p['sub-italic'] ? 'italic' : undefined,
                  color,
                  textShadow: !box && shadow > 0 ? `${shadow}px ${shadow}px ${Math.max(1, shadow)}px rgba(0, 0, 0, 0.5)` : undefined,
                  background: box || undefined,
                  padding: box ? `${0.08 * size}px ${0.3 * size}px` : undefined,
                }}
              />
            ))}
          </div>
        ) : null;
      })}
    </>
  );
}

/** Words as they came to stand in a line, which may be a part of it that went on below. */
interface Run {
  text: string;
  x: number;
  y: number;
  span: Span;
}

const spanStyle = (s: Span): React.CSSProperties => ({ fontWeight: s.b ? 700 : undefined, fontStyle: s.i ? 'italic' : undefined, textDecoration: s.u ? 'underline' : undefined });

/**
 * One line, as the page lays it out. With an outline it's drawn over that, as a drawing: a browser gives a page's own
 * words only an outline with spikes at the corners, and one made of their shadows has steps.
 */
function SubtitleLine({ spans, outline, style }: { spans: Span[]; outline: number; style: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const drawn = outline > 0;
  useLayoutEffect(() => {
    if (!drawn) return setRuns([]);
    const line = ref.current!;
    const look = () => setRuns(runsIn(line, spans));
    look();
    // It wraps elsewhere beside a phone's sheet.
    const wraps = new ResizeObserver(look);
    wraps.observe(line);
    return () => wraps.disconnect();
  }, [spans, drawn, style.fontFamily, style.fontSize, style.fontWeight, style.fontStyle]);
  const words = (width: number) =>
    runs.map((r, i) => (
      <text key={i} x={r.x} y={r.y} style={spanStyle(r.span)} {...(width ? { fill: 'none', stroke: '#000', strokeWidth: width } : { fill: 'currentColor' })}>
        {r.text}
      </text>
    ));
  return (
    <div ref={ref} className="web-sub-line" style={style}>
      {spans.map((span, i) => (
        <span key={i} style={{ ...spanStyle(span), color: runs.length ? 'transparent' : undefined }}>
          {span.text}
        </span>
      ))}
      {runs.length > 0 && (
        <svg aria-hidden>
          {/* Around the letters: half of it is under them. All of it is under all of them. */}
          {words(outline * 2)}
          {words(0)}
        </svg>
      )}
    </div>
  );
}

/** Where the page put the words of `spans` in `line`. */
function runsIn(line: HTMLElement, spans: Span[]): Run[] {
  const box = line.getBoundingClientRect();
  // The player may still be growing to its size.
  const scale = Math.abs(box.width / line.offsetWidth - 1) > 0.01 ? box.width / line.offsetWidth : 1;
  const out: Run[] = [];
  const range = document.createRange();
  spans.forEach((span, n) => {
    const words = line.children[n]?.firstChild;
    if (!words) return;
    const rect = (from: number, to: number) => {
      range.setStart(words, from);
      range.setEnd(words, to);
      return range.getBoundingClientRect();
    };
    const add = (from: number, to: number) => {
      const r = rect(from, to);
      if (r.width) out.push({ text: span.text.slice(from, to), x: (r.left - box.left) / scale, y: (r.top - box.top) / scale, span });
    };
    let from = 0;
    let top: number | undefined;
    for (let i = 0; i < span.text.length; i++) {
      const r = rect(i, i + 1);
      // The space a line ends with takes no room.
      if (!r.width) continue;
      if (top !== undefined && Math.abs(r.top - top) > r.height / 2) {
        add(from, i);
        from = i;
      }
      top = r.top;
    }
    add(from, span.text.length);
  });
  return out;
}

const fallbackFonts = "'Segoe UI', -apple-system, BlinkMacSystemFont, system-ui, sans-serif";

/** mpv colours are #AARRGGBB or #RRGGBB; CSS wants #RRGGBBAA. */
function cssColor(c: string) {
  const hex = c.replace('#', '');
  if (hex.length === 8) return `#${hex.slice(2)}${hex.slice(0, 2)}`;
  if (hex.length === 6) return `#${hex}`;
  return '#ffffff';
}
