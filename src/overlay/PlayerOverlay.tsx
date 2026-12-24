import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { OverlayState } from '../../electron/types';
import SettingsPanel, { type Tab } from './SettingsPanel';
import Timeline, { type Scrub } from './Timeline';
import Artwork from './Artwork';
import { cmd, fmt, restsAt, Slider, useGlassSync, useMedia } from './bits';
import { usePictureTouch } from './touch';
import { useTurn } from './turn';
import { WindowButtons, WindowEdges, windowKey, WindowStrip } from './WindowFrame';
import { Swap } from './icons';
import {
  Back10Icon,
  CloseIcon,
  ExitFullscreenIcon,
  FillIcon,
  FitIcon,
  Forward10Icon,
  FullscreenIcon,
  GearIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  SpeakerIcon,
  SubtitlesIcon,
} from '../components/Icons';
import { useBackCloses } from '../back';
import { act, enter, motionToken, useExit, useHeld } from '../motion';
import { IN_PAGE_PLAYER, IS_MAC_APP, IS_WEB } from '../platform';
import { actionFor, comboLabel, comboOf, FIXED_KEYS, HELD, playerKeys, type PlayerAction } from '../../electron/keys';
import '../shared.css';
import '../motion.css';
import './overlay.css';

/** Fingers, and windows too narrow for everything in one row: the volume is on the device or in the sheet,
 *  and what's about the screen goes to the top corner. */
const COMPACT = '(pointer: coarse), (max-width: 599px)';
/** A phone, either way up: less room around everything. */
const PHONE = '(max-width: 599px), (pointer: coarse) and (max-height: 480px)';
/** A phone or a tablet held upright: the picture leaves room under it, so the sheet goes there, in the bar's place. */
const UPRIGHT = '(max-width: 599px), (pointer: coarse) and (orientation: portrait)';
/** A phone on its side: too low for the sheet over the bar, so it's beside the picture. */
const SIDEWAYS = '(pointer: coarse) and (max-height: 480px)';

/** Mac app on macOS 26+: these controls are in their own view over real Liquid Glass (electron/macControls.ts). */
const NATIVE_GLASS = IS_MAC_APP && typeof document !== 'undefined' && document.documentElement.classList.contains('overlay-mode');
const MAC = typeof document !== 'undefined' && document.documentElement.classList.contains('platform-mac');

/** The icons' size, but for Play and the two with a number in them. */
const ICON = 22;

/** How long the controls stay after the pointer last moved. */
const HIDE_AFTER = 2800;
/** How long a short note over the video stays; a longer one stays as long as it takes to read. */
const NOTE_MS = 1100;
/** Seeks this close together count as one, and the note adds them up ("Forward 30 s"). */
const ADD_UP_MS = 900;
/** How long after the player the title comes, and the bar `--t-gap` after that. The Mac's page is still fading out until then, with its header at the same place. */
const headAfter = () => motionToken('--t-base') * (NATIVE_GLASS ? 1 : 0.5);
/** The spinner comes up only after a wait this long, so a quick seek doesn't flash it. */
const WAIT_MS = 300;
/** How far into the bar's fade the subtitles come back down, and into the sheet's or an offer's. */
const lowerAfter = () => motionToken('--t-base');
const lowerToBarAfter = () => motionToken('--t-base') / 2;

/** A short note over the video. `side`: beside the finger that double-tapped there, else at the top. */
interface Note {
  text: string;
  id: number;
  side?: 'left' | 'right';
}

/** "30 s", "1 min", "1 min 10 s". */
function span(sec: number) {
  const m = Math.floor(sec / 60);
  return [m && `${m} min`, (sec % 60 || !m) && `${sec % 60} s`].filter(Boolean).join(' ');
}

export default function PlayerOverlay() {
  const [s, setS] = useState<OverlayState | null>(null);
  const [active, setActive] = useState(true);
  const [panel, setPanel] = useState<Tab | null>(null);
  const [lastTab, setLastTab] = useState<Tab>('audio');
  const [note, setNote] = useState<Note | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const compact = useMedia(COMPACT);
  const phone = useMedia(PHONE);
  const upright = useMedia(UPRIGHT);
  const sideways = useMedia(SIDEWAYS);
  const rootRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<number>();
  const clickTimer = useRef<number>();
  /** The last click on the picture has paused the video, or played it on. */
  const clickToggled = useRef(false);
  /** Whether the last press was a finger's (touch.ts has what that does). */
  const finger = useRef(false);
  const scrub = useRef<Scrub>(null);
  /** Whether a mouse has moved over the player. A finger leaves things "hovered" where it last tapped, Play on the page before too. */
  const mouse = useRef(false);
  const stateRef = useRef(s);
  stateRef.current = s;
  const panelRef = useRef(panel);
  panelRef.current = panel;

  useEffect(() => {
    window.marquee.overlay.getState().then(setS);
    return window.marquee.overlay.onState(setS);
  }, []);

  // The picture first, then the title, then the bar.
  const here = !!s;
  const settling = !!s?.settling;
  const openedAt = useRef(0);
  useLayoutEffect(() => {
    if (!here) return;
    openedAt.current = performance.now();
    enter(rootRef.current?.querySelector('.ov-head'), stateRef.current?.glass ? 'none' : '0 -8px', headAfter()); // mpv's glass can't follow
  }, [here]);
  useLayoutEffect(() => {
    if (!here || settling) return;
    enter(rootRef.current?.querySelector('.ov-dock'), stateRef.current?.glass ? 'none' : '0 12px', Math.max(0, openedAt.current + headAfter() + motionToken('--t-gap') - performance.now()));
  }, [here, settling]);

  useGlassSync(rootRef, !!s && (!!s.glass || NATIVE_GLASS));

  const poke = useCallback(() => {
    setActive(true);
    window.clearTimeout(hideTimer.current);
    const hide = () => {
      // Not from under a pointer resting on them, or while the keyboard is on them.
      const inUse = `${mouse.current ? '.g:hover, .ov-win:hover, ' : ''}:is(.ov-head, .ov-dock) :focus-visible`;
      if (rootRef.current?.querySelector(inUse)) hideTimer.current = window.setTimeout(hide, HIDE_AFTER);
      else setActive(false);
    };
    hideTimer.current = window.setTimeout(hide, HIDE_AFTER);
  }, []);
  useEffect(() => {
    poke();
    return () => window.clearTimeout(hideTimer.current);
  }, [poke]);

  // Every way into full screen and out of it goes through here (turn.ts).
  const seen = useRef(false);
  const [turning, turn] = useTurn(!!s?.fullscreen, useCallback(() => cmd({ type: 'fullscreen' }), []), poke);
  const fullScreen = useCallback(() => turn(seen.current), [turn]);

  const wheelAcc = useRef(0);
  const pinchAcc = useRef({ by: 0, at: 0 });
  const flash = useCallback((text: string, side?: Note['side']) => setNote({ text, side, id: Date.now() }), []);
  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(null), NOTE_MS + Math.max(0, note.text.length - 20) * 60);
    return () => window.clearTimeout(t);
  }, [note]);
  // Something the player says by itself ("Skipped Intro"): shown once.
  const notice = s?.notice;
  useEffect(() => {
    if (notice) flash(notice.text);
  }, [notice?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const seeks = useRef({ total: 0, at: 0 });
  /** Seeks, and says how far in all while the presses keep coming. */
  const seekBy = useCallback(
    (by: number, side?: Note['side']) => {
      cmd({ type: 'seek-rel', by });
      act(rootRef.current?.querySelector(by < 0 ? '.back10' : '.forward10'), { rotate: by < 0 ? '-50deg' : '50deg' }, '.turns');
      const k = seeks.current;
      const now = Date.now();
      k.total = now - k.at < ADD_UP_MS && Math.sign(k.total) === Math.sign(by) ? k.total + by : by;
      k.at = now;
      flash(`${by < 0 ? 'Back' : 'Forward'} ${span(Math.abs(k.total))}`, side);
    },
    [flash],
  );

  const openPanel = (tab: Tab | null) => {
    setPanel(tab);
    if (tab && tab !== 'subtitles') setLastTab(tab);
  };

  // The player keys, with the user's changes from Settings > Player Keys (electron/keys.ts).
  const [keys, setKeys] = useState(() => playerKeys());
  const keysRef = useRef(keys);
  keysRef.current = keys;
  useEffect(() => {
    window.marquee.settings.get().then((st) => setKeys(playerKeys(st.playerKeys)));
  }, []);
  /** A tooltip with the key that does the same: "Mute (M)". */
  const tip = (text: string, action: PlayerAction) => (keys[action][0] ? `${text} (${comboLabel(keys[action][0], MAC)})` : text);

  /** Runs a player action. Keys pressed in the controls and keys forwarded from mpv's window both end up here. */
  const run = useCallback(
    (action: PlayerAction): void => {
      const st = stateRef.current;
      switch (action) {
        case 'play-pause':
          return cmd({ type: 'toggle-pause' });
        case 'back':
          return seekBy(-10);
        case 'back-long':
          return seekBy(-60);
        case 'forward':
          return seekBy(10);
        case 'forward-long':
          return seekBy(60);
        case 'volume-up':
          cmd({ type: 'volume-rel', by: 5 });
          return flash(`Volume ${Math.min(st?.maxVolume ?? 130, Math.round((st?.volume ?? 100) + 5))}%`);
        case 'volume-down':
          cmd({ type: 'volume-rel', by: -5 });
          return flash(`Volume ${Math.max(0, Math.round((st?.volume ?? 100) - 5))}%`);
        case 'mute':
          cmd({ type: 'toggle-mute' });
          return flash(st?.muted ? 'Sound on' : 'Muted');
        case 'fullscreen':
          return fullScreen();
        case 'audio-next':
          return cmd({ type: 'cycle', prop: 'audio' });
        case 'sub-next':
          return cmd({ type: 'cycle', prop: 'sub' });
        case 'sub-delay-less':
        case 'sub-delay-more': {
          const d = Math.round(((st?.props['sub-delay'] ?? 0) + (action === 'sub-delay-less' ? -0.1 : 0.1)) * 10) / 10;
          cmd({ type: 'set', prop: 'sub-delay', value: d });
          return flash(`Subtitle delay ${d > 0 ? '+' : ''}${d.toFixed(1)} s`);
        }
        case 'stats':
          return cmd({ type: 'stats' });
        case 'confirm':
          if (st?.prompt) cmd({ type: 'skip' });
          return;
        case 'next':
          return cmd({ type: 'next' });
        case 'close':
          return cmd({ type: 'stop' });
      }
    },
    [flash, seekBy, fullScreen],
  );

  /** Handles a key combo (electron/keys.ts). Returns whether it's one of the player's. `held`: it comes from a key that's still down. */
  const handleKey = useCallback(
    (combo: string, held = false): boolean => {
      poke();
      const action = actionFor(combo, keysRef.current);
      if (held && !(action && HELD.has(action))) return !!action || FIXED_KEYS.includes(combo);
      if (combo === 'MediaPlayPause') return (cmd({ type: 'toggle-pause', mediaKey: true }), true);
      if (combo === 'Escape') {
        if (panelRef.current) setPanel(null);
        else if (stateRef.current?.fullscreen) fullScreen();
        else cmd({ type: 'stop' });
        return true;
      }
      if (!action) return false;
      run(action);
      return true;
    },
    [poke, run, fullScreen],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (stateRef.current?.window && windowKey(e)) return;
      // Typing in a field of the settings sheet isn't a shortcut.
      const el = e.target as HTMLElement | null;
      if (el?.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'range' && (el as HTMLInputElement).type !== 'checkbox') return;
      const combo = comboOf(e);
      // On a button the keyboard went to, these press it.
      if ((combo === 'Enter' || combo === 'Space') && el?.matches('button:focus-visible')) return poke();
      if (combo && handleKey(combo, e.repeat)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    const off = window.marquee.overlay.onKey((k) => handleKey(k));
    return () => {
      window.removeEventListener('keydown', onKey);
      off();
    };
  }, [handleKey, poke]);

  // Controls stay up while paused, loading, scrubbing or with the settings sheet open.
  const visible = !!s && (active || s.paused || s.loading || scrubbing || panel !== null);
  seen.current = visible;

  // Mac app: the window's buttons come and go with the controls, and come back when the player closes.
  useEffect(() => {
    if (IS_MAC_APP && here) window.marquee.overlay.windowButtons(visible && !turning);
  }, [here, visible, turning]);
  useEffect(() => () => void (IS_MAC_APP && window.marquee.overlay.windowButtons(true)), []);

  // The shade behind the title reaches the window's edge, so there it's in the page under this window
  // (.wp-top in web.css), which has the window's own corners.
  const shade = visible && !turning;
  useEffect(() => {
    if (NATIVE_GLASS && here) cmd({ type: 'shade', on: shade });
  }, [here, shade]);

  // Mac controls window: on the top strip, clicks go through to the main window, for its buttons and
  // to drag it (electron/macControls.ts). The pointer's moves still arrive, so leaving the strip ends it.
  useEffect(() => {
    if (!NATIVE_GLASS) return;
    let passing = false;
    const onMove = (e: MouseEvent) => {
      const on = !!(e.target as Element | null)?.closest?.('.ov-drag');
      if (on === passing) return;
      passing = on;
      window.marquee.overlay.passThrough(on);
    };
    window.addEventListener('mousemove', onMove);
    return () => {
      window.removeEventListener('mousemove', onMove);
      if (passing) window.marquee.overlay.passThrough(false);
    };
  }, []);

  // What leaves with an animation stays a moment after it's over.
  const sheet = useExit(panel, '--t-fast');
  useBackCloses(!!panel, () => setPanel(null));
  const prompt = useExit(panel ? undefined : s?.prompt, '--t-fast');
  // On its way out Up Next says what it did: by then the next episode has begun.
  const left = useRef(0);
  if (s?.prompt) left.current = s.duration - s.position;
  const waiting = useHeld(!!s && (s.loading || s.buffering), WAIT_MS);
  const wait = useExit(waiting ? { status: s?.status } : undefined, '--t-fast');
  const osd = useExit(note, '--t-fast');

  // The preview above the timeline is right where the lines are, and shows another moment: they step
  // aside while it's dragged. A click there is over sooner than that.
  useEffect(() => {
    if (!scrubbing) return;
    const wait = window.setTimeout(() => cmd({ type: 'sub-hide', on: true }), 150);
    return () => {
      clearTimeout(wait);
      cmd({ type: 'sub-hide', on: false });
    };
  }, [scrubbing]);

  const fill = !!s && s.props.panscan > 0;
  const setFill = (on: boolean) => {
    if (on === fill) return;
    cmd({ type: 'set', prop: 'panscan', value: on ? 1 : 0 });
    flash(on ? 'Fill screen' : 'Fit to screen');
  };

  // Lift subtitles above the control bar while it's showing (like Infuse), back down when it hides. Those at the
  // top of the picture go under the title.
  const asking = panel ? undefined : s?.prompt?.kind;
  // The sheet stands on the bar, so they go above that. On a device held upright the picture moves up out of its
  // way, with its lines (web.css), unless it fills the screen. On a phone's side it's beside them, without the bar.
  const overSheet = !!panel && !sideways && (!upright || fill);
  const alone = !!panel && sideways;
  const [tall, setTall] = useState(0);
  const sheetTall = useRef(0);
  const onTall = useCallback((px: number) => setTall((sheetTall.current = px)), []);
  const stoodOn = useRef({ sheet: false, offer: false });
  useEffect(() => {
    const apply = () => {
      const bar = rootRef.current?.querySelector<HTMLElement>(overSheet ? '.sheet:not(.leaving)' : '.bar');
      // Where it rests, whatever its entrance is doing to it now. The sheet stands on its foot, and is on its way
      // to being this tall.
      let { top } = bar ? restsAt(bar) : { top: 0 };
      if (bar && overSheet) top += bar.offsetHeight - sheetTall.current;
      rootRef.current?.style.setProperty('--under', `${overSheet ? window.innerHeight - top : 0}px`);
      // The skip button and the Up Next card sit right above the bar. Where one reaches in to where
      // the lines are (a phone, a small window), they go above it.
      const ask = asking && rootRef.current?.querySelector<HTMLElement>('.ov-prompt:not(.leaving)');
      if (ask && restsAt(ask).left < window.innerWidth * 0.78) top = Math.min(top, restsAt(ask).top);
      const head = rootRef.current?.querySelector<HTMLElement>('.ov-head');
      const of = (px: number) => Math.round((px / window.innerHeight) * 1000) / 10;
      cmd({
        type: 'sub-lift',
        pct: visible && bar && !alone ? of(window.innerHeight - top + 12) : 0,
        top: visible && head ? of(restsAt(head).top + head.offsetHeight + 8) : 0,
      });
    };
    // Down again only once the bar, the sheet or the offer has almost faded, or they'd fall through it.
    const { sheet, offer } = stoodOn.current;
    const after = !visible ? lowerAfter() : !overSheet && (sheet || (offer && !asking)) ? lowerToBarAfter() : 0;
    stoodOn.current = { sheet: overSheet, offer: !!asking };
    const wait = after ? window.setTimeout(apply, after) : undefined;
    if (!after) apply();
    window.addEventListener('resize', apply);
    return () => {
      clearTimeout(wait);
      window.removeEventListener('resize', apply);
    };
  }, [visible, asking, compact, overSheet, alone, tall]);
  const touch = usePictureTouch({
    visible,
    duration: s?.duration ?? 0,
    sheet: !!panel,
    scrub,
    show: poke,
    hide: () => {
      window.clearTimeout(hideTimer.current);
      setActive(false);
    },
    closeSheet: () => setPanel(null),
    seek: (side) => seekBy(side === 'left' ? -10 : 10, side),
    fullscreen: fullScreen,
    fill: setFill,
  });

  if (!s) return null;
  /** Windows: the window under these, while there's one to be seen as such. */
  const frame = IN_PAGE_PLAYER || s.fullscreen ? undefined : s.window;
  const hasChapters = s.chapters.length > 1;
  const vol = s.muted ? 0 : Math.min(100, s.volume);

  const options = (
    <button className={`ib gear ${panel && panel !== 'subtitles' ? 'on' : ''}`} onClick={() => openPanel(panel && panel !== 'subtitles' ? null : lastTab)} title="Audio & Video" aria-expanded={!!panel && panel !== 'subtitles'}>
      <GearIcon size={ICON} />
    </button>
  );
  const subtitles = (
    <button className={`ib ${panel === 'subtitles' ? 'on' : ''}`} onClick={() => openPanel(panel === 'subtitles' ? null : 'subtitles')} title="Subtitles" aria-expanded={panel === 'subtitles'}>
      <SubtitlesIcon size={ICON} />
    </button>
  );
  /** What's about the screen: the picture to its edges, and all of it. */
  const screen = (
    <>
      <button className="ib" onClick={() => setFill(!fill)} title={fill ? 'Fit to Screen' : 'Fill Screen'} aria-pressed={fill}>
        <Swap on={fill} a={<FillIcon size={ICON} />} b={<FitIcon size={ICON} />} />
      </button>
      <button className="ib" onClick={fullScreen} title={tip(s.fullscreen ? 'Exit Full Screen' : 'Full Screen', 'fullscreen')} aria-pressed={s.fullscreen}>
        <Swap on={s.fullscreen} a={<FullscreenIcon size={ICON} />} b={<ExitFullscreenIcon size={ICON} />} />
      </button>
    </>
  );

  return (
    <div
      ref={rootRef}
      className={[
        'ov',
        visible ? 'show' : 'idle',
        s.opening && 'opening',
        compact && 'compact',
        phone && 'phone',
        upright && 'upright',
        panel && 'sheeted',
        turning && 'turning',
        turning === 'gone' && 'gone',
        settling && 'settling',
        s.glass && 'glass-on',
        IS_MAC_APP && 'mac',
        NATIVE_GLASS && 'native-glass',
        IS_MAC_APP && !s.fullscreen && 'mac-buttons',
        frame && 'win',
        frame?.round && 'round',
        s.veil && 'veil',
      ]
        .filter(Boolean)
        .join(' ')}
      onPointerDownCapture={(e) => {
        finger.current = e.pointerType === 'touch';
        if (finger.current) mouse.current = false;
      }}
      onPointerMoveCapture={(e) => {
        if (e.pointerType === 'mouse') mouse.current = true;
      }}
      onMouseMove={poke}
      onMouseDown={poke}
      // A clicked button keeps focus, and its focus ring, until the next click; keyboard users
      // (Tab) still get the ring.
      onMouseUp={() => {
        const el = document.activeElement as HTMLElement | null;
        if (el?.tagName === 'BUTTON') el.blur();
      }}>
      {!IN_PAGE_PLAYER && <Artwork s={s} />}
      <div
        className="ov-surface"
        {...touch}
        onClick={(e) => {
          if (finger.current) return; // touch.ts
          if (e.detail && e.detail % 2 === 0) return; // the second of two: onDoubleClick
          window.clearTimeout(clickTimer.current);
          clickToggled.current = false;
          if (panel) return setPanel(null);
          clickTimer.current = window.setTimeout(() => {
            clickToggled.current = true;
            cmd({ type: 'toggle-pause' });
          }, 220);
        }}
        onDoubleClick={() => {
          if (finger.current) return;
          window.clearTimeout(clickTimer.current);
          // A slow double click: its first half had already counted as a click of its own.
          if (clickToggled.current) cmd({ type: 'toggle-pause' });
          clickToggled.current = false;
          fullScreen();
        }}
        onWheel={(e) => {
          // Two fingers spread or closed on a trackpad. In a browser that zooms the page.
          if (e.ctrlKey) {
            const k = pinchAcc.current;
            const at = Date.now();
            k.by = at - k.at < 300 ? k.by + e.deltaY : e.deltaY;
            k.at = at;
            if (IS_WEB || Math.abs(k.by) < 12) return;
            setFill(k.by < 0);
            k.by = 0;
            return;
          }
          poke();
          // A mouse wheel notch is about 100 units; a trackpad sends many tiny ones. Step once per
          // notch's worth so a trackpad swipe doesn't slam the volume to 0 or 130.
          wheelAcc.current += e.deltaY;
          if (Math.abs(wheelAcc.current) < 40) return;
          const by = wheelAcc.current < 0 ? 2 : -2;
          wheelAcc.current = 0;
          const v = Math.max(0, Math.min(stateRef.current?.maxVolume ?? 130, Math.round((stateRef.current?.volume ?? 100) + by)));
          cmd({ type: 'volume-rel', by });
          flash(`Volume ${v}%`);
        }}
      />

      {!NATIVE_GLASS && <div className="ov-top" />}
      {NATIVE_GLASS && !s.fullscreen && <div className="ov-drag" />}
      {frame && <WindowStrip touch={touch} />}
      <div className="ov-head">
        <button className="g ov-close" data-glass onClick={() => cmd({ type: 'stop' })} title="Close (Esc)" aria-label="Close">
          <CloseIcon size={ICON} />
        </button>
        <div className="ov-names">
          {s.title && <div className="ov-title">{s.title}</div>}
          {s.subtitle && <div className="ov-sub">{s.subtitle}</div>}
        </div>
        {compact && (
          <div className="g ov-screen" data-glass>
            {screen}
          </div>
        )}
      </div>
      {frame && <WindowButtons {...frame} />}

      {wait.shown && (
        <div className={`ov-wait ${wait.leaving ? 'leaving' : ''}`} role="status" aria-label={wait.shown.status || 'Loading'}>
          <div className="spinner" />
          {wait.shown.status && <div className="ov-status">{wait.shown.status}</div>}
        </div>
      )}

      <div className="ov-frame">
        {prompt.shown && (
          <div className={`ov-prompt ${prompt.leaving ? 'leaving' : ''}`}>
            {prompt.shown.kind === 'skip' ? (
              <button className="g prompt" data-glass onClick={() => cmd({ type: 'skip' })}>
                {prompt.shown.label}
              </button>
            ) : (
              <UpNext next={prompt.shown} left={left.current} />
            )}
          </div>
        )}
        {sheet.shown && <SettingsPanel s={s} tab={sheet.shown} setTab={openPanel} onClose={() => setPanel(null)} onTall={onTall} leaving={sheet.leaving} />}
        <div className="ov-dock">
          <div className="g bar" data-glass>
            <div className="bar-row">
              <div className="bar-side left">
                {compact ? (
                  options
                ) : (
                  <>
                    <button className="ib" onClick={() => cmd({ type: 'toggle-mute' })} title={tip(s.muted ? 'Unmute' : 'Mute', 'mute')} aria-pressed={s.muted}>
                      <SpeakerIcon size={ICON} level={vol === 0 ? 0 : vol < 34 ? 1 : vol < 67 ? 2 : 3} />
                    </button>
                    <Slider className="vol" label="Volume" valueText={(v) => `${Math.round(v)}%`} value={vol} min={0} max={100} onChange={(v) => cmd({ type: 'volume', value: v })} />
                  </>
                )}
              </div>
              <div className="bar-center">
                <button
                  className="ib"
                  onClick={(e) => {
                    act(e.currentTarget, { translate: '-4px 0' });
                    cmd({ type: 'chapter', by: -1 });
                  }}
                  title={hasChapters ? 'Previous Chapter' : 'Restart'}
                >
                  <PreviousIcon size={ICON} />
                </button>
                <button className="ib back10" onClick={() => seekBy(-10)} title={tip('Back 10 s', 'back')}>
                  <Back10Icon size={24} />
                </button>
                <button className="ib lg" onClick={() => cmd({ type: 'toggle-pause' })} title={tip(s.paused ? 'Play' : 'Pause', 'play-pause')}>
                  <Swap on={s.paused} a={<PauseIcon size={30} />} b={<PlayIcon size={30} />} />
                </button>
                <button className="ib forward10" onClick={() => seekBy(10)} title={tip('Forward 10 s', 'forward')}>
                  <Forward10Icon size={24} />
                </button>
                <button
                  className="ib"
                  disabled={!s.hasNext && !hasChapters}
                  onClick={(e) => {
                    act(e.currentTarget, { translate: '4px 0' });
                    cmd(s.hasNext ? { type: 'next' } : { type: 'chapter', by: 1 });
                  }}
                  title={s.hasNext ? tip('Next Episode', 'next') : 'Next Chapter'}
                >
                  <NextIcon size={ICON} />
                </button>
              </div>
              <div className="bar-side right">
                {compact ? (
                  subtitles
                ) : (
                  <>
                    {options}
                    {subtitles}
                    {screen}
                  </>
                )}
              </div>
            </div>
            <Timeline s={s} visible={visible} onScrub={setScrubbing} scrub={scrub} />
          </div>
        </div>
      </div>

      {s.stats && (
        <dl className="g solid ov-stats" aria-label="Statistics">
          {s.stats.map((line) => {
            const [, name, value] = /^(.+?): (.*)$/.exec(line) ?? ['', '', line];
            return (
              <Fragment key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </Fragment>
            );
          })}
        </dl>
      )}

      {osd.shown && (
        <div key={osd.shown.side ?? 'top'} className={`g solid ov-osd ${osd.shown.side ?? ''} ${osd.leaving ? 'leaving' : ''}`} role="status">
          {osd.shown.side && (
            // A new one for every tap, so it turns each time.
            <span key={osd.shown.id} className="osd-icon" style={{ '--turn': osd.shown.side === 'left' ? '-50deg' : '50deg' } as CSSProperties}>
              {osd.shown.side === 'left' ? <Back10Icon size={28} /> : <Forward10Icon size={28} />}
            </span>
          )}
          <span>{osd.shown.text}</span>
        </div>
      )}
      {frame && !frame.maximized && <WindowEdges {...frame} />}
    </div>
  );
}

/** The next episode: play it now, or stay with this one. A ring around Play fills up until it goes by itself. */
function UpNext({ next, left }: { next: Extract<OverlayState['prompt'], { kind: 'next' }>; left: number }) {
  // How long was left when the card appeared: the ring runs from there to the end.
  const from = useRef(left);
  if (left > from.current) from.current = left;
  const f = from.current > 0 ? Math.min(1, Math.max(0, 1 - left / from.current)) : 1;
  return (
    <div className="g upnext" data-glass>
      <button className="upnext-play" onClick={() => cmd({ type: 'next' })} title="Play the next episode">
        <span className="upnext-art">
          {next.image && <img src={next.image} alt="" />}
          <span className="upnext-go">
            {next.auto && (
              <svg viewBox="0 0 40 40" aria-hidden="true">
                <circle cx="20" cy="20" r="18.5" pathLength={1} />
                <circle cx="20" cy="20" r="18.5" pathLength={1} style={{ strokeDashoffset: 1 - f }} />
              </svg>
            )}
            <PlayIcon size={18} />
          </span>
        </span>
        <span className="upnext-text">
          <span className="upnext-label">
            Up Next
            {next.auto && left > 0 && <span className="upnext-in">{fmt(Math.ceil(left))}</span>}
          </span>
          <span className="upnext-title">{next.title}</span>
          <span className="upnext-code">{next.code}</span>
        </span>
      </button>
      <button className="ib" onClick={() => cmd({ type: 'stay' })} title="Cancel Up Next">
        <CloseIcon size={18} />
      </button>
    </div>
  );
}
