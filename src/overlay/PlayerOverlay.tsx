import { useCallback, useEffect, useRef, useState } from 'react';
import type { OverlayState } from '../../electron/types';
import SettingsPanel, { type Tab } from './SettingsPanel';
import Timeline from './Timeline';
import { cmd, Slider, useGlassSync } from './bits';
import { I, Ico } from './icons';
import { IS_MAC_APP } from '../platform';
import { actionFor, comboOf, playerKeys, type PlayerAction } from '../../electron/keys';
import './overlay.css';

/** Mac app on macOS 26+: these controls are in their own view over real Liquid Glass (electron/macControls.ts). */
const NATIVE_GLASS = IS_MAC_APP && typeof document !== 'undefined' && document.documentElement.classList.contains('overlay-mode');

const HIDE_AFTER = 2800;

export default function PlayerOverlay() {
  const [s, setS] = useState<OverlayState | null>(null);
  const [active, setActive] = useState(true);
  const [panel, setPanel] = useState<Tab | null>(null);
  const [lastTab, setLastTab] = useState<Tab>('audio');
  const [osd, setOsd] = useState<{ text: string; key: number } | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<number>();
  const clickTimer = useRef<number>();
  /** Touch: whether the last press was a finger, the controls' visibility when it went down, and the last tap. */
  const touch = useRef<{ on: boolean; wasVisible: boolean; last?: { t: number; x: number } }>({ on: false, wasVisible: false });
  const stateRef = useRef(s);
  stateRef.current = s;
  const panelRef = useRef(panel);
  panelRef.current = panel;

  useEffect(() => {
    window.marquee.overlay.getState().then(setS);
    return window.marquee.overlay.onState(setS);
  }, []);

  useGlassSync(rootRef, !!s?.glass || NATIVE_GLASS);

  const poke = useCallback(() => {
    setActive(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setActive(false), HIDE_AFTER);
  }, []);
  useEffect(() => poke(), [poke]);

  const wheelAcc = useRef(0);
  const flash = useCallback((text: string) => setOsd({ text, key: Date.now() }), []);
  useEffect(() => {
    if (!osd) return;
    const t = window.setTimeout(() => setOsd(null), 1200);
    return () => window.clearTimeout(t);
  }, [osd]);
  // The player skipped a segment by itself ("Skipped Intro"): say so once.
  const notice = s?.notice;
  useEffect(() => {
    if (notice) flash(notice.text);
  }, [notice?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const openPanel = (tab: Tab | null) => {
    setPanel(tab);
    if (tab && tab !== 'subtitles') setLastTab(tab);
  };

  // The player keys, with the user's changes from Settings > Player Keys (electron/keys.ts).
  const keysRef = useRef(playerKeys());
  useEffect(() => {
    window.marquee.settings.get().then((st) => (keysRef.current = playerKeys(st.playerKeys)));
  }, []);

  /** Runs a player action. Keys pressed in the controls and keys forwarded from mpv's window both end up here. */
  const run = useCallback(
    (action: PlayerAction): void => {
      const st = stateRef.current;
      switch (action) {
        case 'play-pause':
          return cmd({ type: 'toggle-pause' });
        case 'back':
        case 'back-long': {
          const long = action === 'back-long';
          cmd({ type: 'seek-rel', by: long ? -60 : -10 });
          return flash(long ? 'Back 1 min' : 'Back 10 s');
        }
        case 'forward':
        case 'forward-long': {
          const long = action === 'forward-long';
          cmd({ type: 'seek-rel', by: long ? 60 : 10 });
          return flash(long ? 'Forward 1 min' : 'Forward 10 s');
        }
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
          return cmd({ type: 'fullscreen' });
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
    [flash],
  );

  /** Handles a key combo (electron/keys.ts). Returns whether it did something. */
  const handleKey = useCallback(
    (combo: string): boolean => {
      poke();
      if (combo === 'MediaPlayPause') return (cmd({ type: 'toggle-pause' }), true);
      if (combo === 'Escape') {
        if (panelRef.current) setPanel(null);
        else if (stateRef.current?.fullscreen) cmd({ type: 'fullscreen' });
        else cmd({ type: 'stop' });
        return true;
      }
      const action = actionFor(combo, keysRef.current);
      if (!action) return false;
      run(action);
      return true;
    },
    [poke, run],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Typing in a field of the settings sheet isn't a shortcut.
      const el = e.target as HTMLElement | null;
      if (el?.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'range' && (el as HTMLInputElement).type !== 'checkbox') return;
      const combo = comboOf(e);
      if (combo && handleKey(combo)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    const off = window.marquee.overlay.onKey((k) => handleKey(k));
    return () => {
      window.removeEventListener('keydown', onKey);
      off();
    };
  }, [handleKey]);

  // Controls stay up while paused, loading, scrubbing or with the settings sheet open.
  const visible = !!s && (active || s.paused || s.loading || scrubbing || panel !== null);

  // Mac app: the window's buttons come and go with the controls, and come back when the player closes.
  useEffect(() => {
    if (!IS_MAC_APP) return;
    window.marquee.overlay.windowButtons(visible);
  }, [visible]);
  useEffect(() => () => void (IS_MAC_APP && window.marquee.overlay.windowButtons(true)), []);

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

  // Lift subtitles above the control bar while it's showing (like Infuse), back down when it hides.
  useEffect(() => {
    const apply = () => {
      const bar = rootRef.current?.querySelector('.bar');
      const pct = visible && bar ? ((window.innerHeight - bar.getBoundingClientRect().top + 12) / window.innerHeight) * 100 : 0;
      cmd({ type: 'sub-lift', pct: Math.round(pct * 10) / 10 });
    };
    apply();
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
  }, [visible]);

  if (!s) return null;
  const hasChapters = s.chapters.length > 1;
  const vol = s.muted ? 0 : Math.min(100, s.volume);
  const volIcon = vol === 0 ? I.speakerMute : vol < 34 ? I.speaker0 : vol < 67 ? I.speaker1 : I.speaker2;
  const fill = s.props.panscan > 0;

  return (
    <div
      ref={rootRef}
      className={`ov ${visible ? 'show' : 'idle'} ${s.glass ? 'glass-on' : ''} ${IS_MAC_APP ? 'mac' : ''} ${NATIVE_GLASS ? 'native-glass' : ''} ${IS_MAC_APP && !s.fullscreen ? 'mac-buttons' : ''}`}
      onMouseMove={poke}
      onMouseDown={poke}
      // A clicked button keeps focus, and its focus ring, until the next click; keyboard users
      // (Tab) still get the ring.
      onMouseUp={() => {
        const el = document.activeElement as HTMLElement | null;
        if (el?.tagName === 'BUTTON') el.blur();
      }}>
      <div
        className="ov-surface"
        onPointerDown={(e) => {
          touch.current.on = e.pointerType === 'touch';
          touch.current.wasVisible = visible;
        }}
        onPointerUp={(e) => {
          // Touch (STANDARDS §8): tap shows or hides the controls; double-tap the left or right
          // third seeks 10 s, the middle toggles fullscreen.
          if (e.pointerType !== 'touch') return;
          const now = Date.now();
          const rect = e.currentTarget.getBoundingClientRect();
          const third = (e.clientX - rect.left) / rect.width;
          const last = touch.current.last;
          window.clearTimeout(clickTimer.current);
          if (last && now - last.t < 300 && Math.abs(e.clientX - last.x) < 60) {
            touch.current.last = undefined;
            if (third < 1 / 3) (cmd({ type: 'seek-rel', by: -10 }), flash('Back 10 s'));
            else if (third > 2 / 3) (cmd({ type: 'seek-rel', by: 10 }), flash('Forward 10 s'));
            else cmd({ type: 'fullscreen' });
            return;
          }
          touch.current.last = { t: now, x: e.clientX };
          const wasVisible = touch.current.wasVisible;
          clickTimer.current = window.setTimeout(() => {
            if (panelRef.current) return setPanel(null);
            if (wasVisible) {
              window.clearTimeout(hideTimer.current);
              setActive(false);
            } else poke();
          }, 300);
        }}
        onClick={() => {
          if (touch.current.on) return; // handled on pointer up
          if (panel) return setPanel(null);
          window.clearTimeout(clickTimer.current);
          clickTimer.current = window.setTimeout(() => cmd({ type: 'toggle-pause' }), 220);
        }}
        onDoubleClick={() => {
          if (touch.current.on) return;
          window.clearTimeout(clickTimer.current);
          cmd({ type: 'fullscreen' });
        }}
        onWheel={(e) => {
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

      <div className="ov-top" />
      {NATIVE_GLASS && !s.fullscreen && <div className="ov-drag" />}
      <button className="g ov-close" data-glass onClick={() => cmd({ type: 'stop' })} title="Close (Esc)">
        <Ico svg={I.dismiss} size={14} />
        <span>Close</span>
      </button>

      {!s.loading && (
        <div className="ov-info">
          <div className="ov-title">{s.title}</div>
          {s.subtitle && <div className="ov-sub">{s.subtitle}</div>}
        </div>
      )}

      {(s.loading || s.buffering) && <div className="ov-spinner" />}

      {s.prompt && (
        <div className="ov-prompt">
          {s.prompt.kind === 'skip' ? (
            <button className="g prompt" data-glass onClick={() => cmd({ type: 'skip' })}>
              {s.prompt.label}
            </button>
          ) : (
            <button className="g upnext" data-glass onClick={() => cmd({ type: 'next' })}>
              {s.prompt.image && <img src={s.prompt.image} alt="" />}
              <div className="upnext-text">
                <div className="upnext-label">Up Next</div>
                <div className="upnext-title">{s.prompt.title}</div>
                <div className="upnext-code">{s.prompt.code}</div>
              </div>
            </button>
          )}
        </div>
      )}

      <div className="ov-dock">
        {panel && <SettingsPanel s={s} tab={panel} setTab={openPanel} onClose={() => setPanel(null)} />}
        <div className="g bar" data-glass>
          <div className="bar-row">
            <div className="bar-side left">
              <button className="ib" onClick={() => cmd({ type: 'toggle-mute' })} title="Mute (M)" aria-pressed={s.muted}>
                <Ico svg={volIcon} />
              </button>
              <Slider className="vol" label="Volume" valueText={(v) => `${Math.round(v)}%`} value={vol} min={0} max={100} onChange={(v) => cmd({ type: 'volume', value: v })} />
            </div>
            <div className="bar-center">
              <button className="ib" onClick={() => cmd({ type: 'chapter', by: -1 })} title={hasChapters ? 'Previous chapter' : 'Restart'}>
                <Ico svg={I.previous} />
              </button>
              <button className="ib" onClick={() => (cmd({ type: 'seek-rel', by: -10 }), flash('Back 10 s'))} title="Back 10 s (←)">
                <Ico svg={I.back10} size={22} />
              </button>
              <button className="ib lg" onClick={() => cmd({ type: 'toggle-pause' })} title="Play/Pause (Space)">
                <Ico svg={s.paused ? I.play : I.pause} size={28} />
              </button>
              <button className="ib" onClick={() => (cmd({ type: 'seek-rel', by: 10 }), flash('Forward 10 s'))} title="Forward 10 s (→)">
                <Ico svg={I.forward10} size={22} />
              </button>
              <button
                className="ib"
                disabled={!s.hasNext && !hasChapters}
                onClick={() => (s.hasNext ? cmd({ type: 'next' }) : cmd({ type: 'chapter', by: 1 }))}
                title={s.hasNext ? 'Next episode (N)' : 'Next chapter'}
              >
                <Ico svg={I.next} />
              </button>
            </div>
            <div className="bar-side right">
              <button className={`ib ${panel && panel !== 'subtitles' ? 'on' : ''}`} onClick={() => openPanel(panel && panel !== 'subtitles' ? null : lastTab)} title="Audio & video" aria-expanded={!!panel && panel !== 'subtitles'}>
                <Ico svg={I.settings} />
              </button>
              <button className={`ib ${panel === 'subtitles' ? 'on' : ''}`} onClick={() => openPanel(panel === 'subtitles' ? null : 'subtitles')} title="Subtitles" aria-expanded={panel === 'subtitles'}>
                <Ico svg={I.subtitles} />
              </button>
              <button
                className={`ib ${fill ? 'on' : ''}`}
                onClick={() => {
                  cmd({ type: 'set', prop: 'panscan', value: fill ? 0 : 1 });
                  flash(fill ? 'Fit to screen' : 'Fill screen');
                }}
                title="Fill screen"
                aria-pressed={fill}
              >
                <Ico svg={fill ? I.scaleFill : I.scaleFit} />
              </button>
              <button className="ib" onClick={() => cmd({ type: 'fullscreen' })} title="Fullscreen (F)" aria-pressed={s.fullscreen}>
                <Ico svg={s.fullscreen ? I.exitFullscreen : I.fullscreen} />
              </button>
            </div>
          </div>
          <Timeline s={s} onScrub={setScrubbing} />
        </div>
      </div>

      {s.stats && (
        <div className="g solid ov-stats" role="status" aria-label="Playback stats">
          {s.stats.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
      )}

      {osd && (
        <div key={osd.key} className="g solid ov-osd">
          {osd.text}
        </div>
      )}
    </div>
  );
}
