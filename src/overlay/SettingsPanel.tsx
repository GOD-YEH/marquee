// The player's sheet: subtitles, audio and video. It stands on the bar, as wide as that, and is as tall as what's in
// it; its tabs are at its foot, so they stay under the pointer. It's made of the app's own parts (docs/STANDARDS.md §4):
// the tabs, a menu's choices, the switch, and one slider for everything that slides.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { PLAYER_DEFAULTS, type OverlayState, type PictureModeState, type PlayerProp, type QualityState, type TrackInfo, type UpscalingState } from '../../electron/types';
import { trackLabel } from '../../electron/names';
import { limitName, qualityName, rateName, type Quality } from '../../electron/quality';
import { CheckIcon, ChevronLeft, ChevronRight, CloseIcon, MinusIcon, PlusIcon } from '../components/Icons';
import { cmd, Slider } from './bits';
import { installedSubFonts, subFont, type SubFont } from './fonts';
import { Glide, motionToken, reducedMotion } from '../motion';

export type Tab = 'subtitles' | 'audio' | 'video';

const set = (prop: PlayerProp, value: number | string | boolean) => cmd({ type: 'set', prop, value });
const reset = (...props: PlayerProp[]) => cmd({ type: 'reset', props });

/** A value as it can be compared: mpv says "yes" and "-1.000", and a colour comes with or without its opacity. */
function plain(value: unknown) {
  const v = String(value).toLowerCase();
  if (v === 'yes' || v === 'no') return String(v === 'yes');
  if (v.startsWith('#')) return v.slice(-6);
  return v && Number.isFinite(Number(v)) ? String(Math.round(Number(v) * 1000)) : v;
}
/** What puts these back as they were, when one of them has been changed. */
const resets = (s: OverlayState, ...props: PlayerProp[]) => (props.some((p) => plain(s.props[p]) !== plain(PLAYER_DEFAULTS[p])) ? () => reset(...props) : undefined);

const TABS: [Tab, string][] = [
  ['subtitles', 'Subtitles'],
  ['audio', 'Audio'],
  ['video', 'Video'],
];

export default function SettingsPanel({
  s,
  tab,
  setTab,
  onClose,
  onTall,
  leaving,
}: {
  s: OverlayState;
  tab: Tab;
  setTab: (t: Tab) => void;
  onClose: () => void;
  /** How tall it is, or is about to be: the subtitles go above it. */
  onTall: (px: number) => void;
  /** Closing: it fades away before it's gone. */
  leaving?: boolean;
}) {
  // A page further in, opened from one of the tabs' rows (like a settings app). The next video may not have one.
  const [further, setPage] = useState<'font' | 'quality' | null>(null);
  useEffect(() => setPage(null), [tab]);
  const page = further === 'quality' && !s.quality ? null : further;

  // What comes in slides from the side it's on: tabs lie side by side, and those pages are further in.
  const place = TABS.findIndex(([t]) => t === tab) + (page ? 10 : 0);
  const was = useRef({ place, from: '' });
  if (was.current.place !== place) was.current = { place, from: place > was.current.place ? 'from-right' : 'from-left' };
  const ref = useRef<HTMLDivElement>(null);
  useGrow(ref, place, onTall);

  return (
    <div ref={ref} className={`g sheet ${leaving ? 'leaving' : ''}`} data-glass="panel" onClick={(e) => e.stopPropagation()}>
      <div key={place} className={`sheet-body ${was.current.from}`}>
        {page === 'font' && <FontPicker current={String(s.props['sub-font'])} onPick={(f) => set('sub-font', f.family)} />}
        {page === 'quality' && <QualityPicker q={s.quality!} />}
        {!page && tab === 'subtitles' && <Subtitles s={s} onFont={() => setPage('font')} />}
        {!page && tab === 'audio' && <Audio s={s} />}
        {!page && tab === 'video' && <Video s={s} onQuality={() => setPage('quality')} />}
      </div>
      <div className="sheet-foot">
        {page ? (
          <>
            <button className="sheet-btn" onClick={() => setPage(null)} title="Back">
              <ChevronLeft size={20} />
            </button>
            <div className="sheet-title">{page === 'font' ? 'Font' : 'Quality'}</div>
          </>
        ) : (
          <Seg className="big" label="Settings" value={tab} options={TABS} onChange={(t) => setTab(t as Tab)} stretch />
        )}
        <button className="sheet-btn" onClick={onClose} title="Close">
          <CloseIcon size={20} />
        </button>
      </div>
    </div>
  );
}

/** What's longer than its place opens with the chosen one in sight. */
function showChosen(body: HTMLElement) {
  const on = body.querySelector<HTMLElement>('.opt.on');
  for (let box = on?.parentElement; box && body.contains(box); box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight) continue;
    const [a, b] = [on!.getBoundingClientRect(), box.getBoundingClientRect()];
    // Its ends are soft (overlay.css).
    if (a.bottom > b.bottom - 12) box.scrollTop += (a.top + a.bottom - b.top - b.bottom) / 2;
  }
}

/**
 * The sheet is as tall as what's in it, and stands on its foot: when that changes (it opens, another tab), its top
 * edge goes there and uncovers what's in it, which stays where it is. `onTall` is told how tall it's going to be:
 * the subtitles go up a moment before the edge does, and down a moment after it (PlayerOverlay.tsx), so it never
 * runs over them.
 */
function useGrow(ref: RefObject<HTMLDivElement | null>, place: number, onTall: (px: number) => void) {
  const told = useRef(onTall);
  told.current = onTall;
  const before = useRef<number>();
  const drawn = useRef(place);
  // Right before what's in it changes, which may be on its way still.
  if (drawn.current !== place && ref.current) before.current = ref.current.offsetHeight;
  useLayoutEffect(() => {
    const sheet = ref.current!;
    const [body, foot] = sheet.children as unknown as HTMLElement[];
    const [tall, inside] = [sheet.offsetHeight, body.offsetHeight];
    drawn.current = place;
    told.current(tall);
    showChosen(body);
    // Where mpv draws the glass it can't follow an edge frame for frame.
    if (reducedMotion() || sheet.closest('.glass-on')) return;
    // Beside the picture it comes in from its side (overlay.css).
    const beside = getComputedStyle(sheet).justifySelf === 'end';
    const from = before.current ?? (beside ? tall : foot.offsetHeight + 6);
    if (from === tall) return;
    const how = { duration: motionToken('--t-slow'), easing: motionToken('--ease-out'), delay: tall > from ? motionToken('--t-gap') : 0, fill: 'backwards' as const };
    const moves = [
      sheet.animate([{ height: `${from}px` }, { height: `${tall}px` }], how),
      body.animate([{ flex: 'none', height: `${inside}px` }, { flex: 'none', height: `${inside}px` }], how),
    ];
    return () => moves.forEach((m) => m.cancel());
  }, [ref, place]);
  // The window changed size, or another episode has more tracks.
  useEffect(() => {
    const sheet = ref.current!;
    const watch = new ResizeObserver(() => sheet.getAnimations().length || told.current(sheet.offsetHeight));
    watch.observe(sheet);
    return () => watch.disconnect();
  }, [ref]);
}

// ---------------- Tabs ----------------

const SUB_COLORS = [
  ['FFFFFF', 'White'],
  ['FFE14D', 'Yellow'],
  ['A8E6FF', 'Light blue'],
  ['BDBDBD', 'Gray'],
];

function Subtitles({ s, onFont }: { s: OverlayState; onFont: () => void }) {
  const p = s.props;
  const color = String(p['sub-color']).replace('#', '').slice(-6).toUpperCase();
  const font = subFont(String(p['sub-font']));
  return (
    <>
      <div className="col">
        <TrackList label="Subtitle track" tracks={s.tracks.filter((t) => t.type === 'sub')} offOption onPick={(id) => cmd({ type: 'sid', id })} />
        <Section title="Position and Timing" onReset={resets(s, 'sub-pos', 'sub-delay')}>
          <SliderRow label="Position" min={50} max={100} step={1} value={p['sub-pos']} text={(v) => (v >= 100 ? 'Bottom' : `${Math.round(100 - v)}% up`)} onChange={(v) => set('sub-pos', v)} onReset={() => reset('sub-pos')} />
          <Stepper label="Delay" value={p['sub-delay']} step={0.1} text={(v) => (v === 0 ? '0 s' : `${v > 0 ? '+' : ''}${v.toFixed(1)} s`)} onChange={(v) => set('sub-delay', v)} />
        </Section>
        {!hidden(s, 'sub-ass-override') && (
          <Section title="Styled Subtitles">
            <Row label="Use my style" hint="Apply these settings to anime (ASS) subtitles too" wide>
              <Switch label="Use my style" on={p['sub-ass-override'] === 'force'} onChange={(v) => set('sub-ass-override', v ? 'force' : 'scale')} />
            </Row>
          </Section>
        )}
      </div>
      <div className="col">
        <Section title="Text" onReset={resets(s, 'sub-font', 'sub-scale', 'sub-bold', 'sub-italic')}>
          <FurtherRow label="Font" value={font?.label ?? (String(p['sub-font']) || 'Default')} css={font?.css} onClick={onFont} />
          <SliderRow label="Size" min={0.5} max={2} step={0.05} value={p['sub-scale']} text={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set('sub-scale', v)} onReset={() => reset('sub-scale')} />
          <div className="pair">
            <Row label="Bold">
              <Switch label="Bold" on={!!p['sub-bold']} onChange={(v) => set('sub-bold', v)} />
            </Row>
            <Row label="Italic">
              <Switch label="Italic" on={!!p['sub-italic']} onChange={(v) => set('sub-italic', v)} />
            </Row>
          </div>
        </Section>
        <Section title="Style" onReset={resets(s, 'sub-color', 'sub-border-style', 'sub-border-size', 'sub-shadow-offset')}>
          <Row label="Color">
            <div className="swatches">
              {SUB_COLORS.map(([c, name]) => (
                <button key={c} className={`swatch ${color === c ? 'on' : ''}`} style={{ background: `#${c}` }} onClick={() => set('sub-color', `#${c}`)} title={name} aria-label={name} aria-pressed={color === c} />
              ))}
            </div>
          </Row>
          <Row label="Background">
            <Seg
              label="Background"
              value={String(p['sub-border-style'])}
              options={[
                ['outline-and-shadow', 'None'],
                ['background-box', 'Box'],
                ['opaque-box', 'Shade'],
              ]}
              onChange={(v) => set('sub-border-style', v)}
            />
          </Row>
          <SliderRow label="Outline" min={0} max={5} step={0.5} value={p['sub-border-size']} text={(v) => (v === 0 ? 'Off' : v.toFixed(1))} onChange={(v) => set('sub-border-size', v)} onReset={() => reset('sub-border-size')} />
          <SliderRow label="Shadow" min={0} max={4} step={0.5} value={p['sub-shadow-offset']} text={(v) => (v === 0 ? 'Off' : v.toFixed(1))} onChange={(v) => set('sub-shadow-offset', v)} onReset={() => reset('sub-shadow-offset')} />
        </Section>
      </div>
    </>
  );
}

/** Installed subtitle fonts, each previewed in its own typeface, grouped by script. */
function FontPicker({ current, onPick }: { current: string; onPick: (f: SubFont) => void }) {
  const fonts = useMemo(() => installedSubFonts(), []);
  const group = (g: SubFont['group']) => {
    const list = fonts.filter((x) => x.group === g);
    return (
      list.length > 0 && (
        <Section key={g} title={g}>
          <div className="opts">
            {list.map((sf) => (
              <button key={sf.family} className={`opt ${current === sf.family ? 'on' : ''}`} onClick={() => onPick(sf)} aria-pressed={current === sf.family}>
                <Tick on={current === sf.family} />
                <span className="opt-main" style={sf.css}>
                  {sf.label ?? sf.family}
                </span>
                <span className="opt-sample" style={sf.css}>
                  {sf.sample}
                </span>
              </button>
            ))}
          </div>
        </Section>
      )
    );
  };
  return (
    <>
      <div className="col">
        {group('Standard')}
        <div className="note">Plain subtitles (SRT) use this font. Anime (ASS) subtitles keep their own fonts unless “Use my style” is on.</div>
      </div>
      <div className="col">{(['Chinese', 'Japanese', 'Korean'] as const).map(group)}</div>
    </>
  );
}

function Audio({ s }: { s: OverlayState }) {
  const p = s.props;
  return (
    <>
      <div className="col">
        <TrackList label="Audio track" tracks={s.tracks.filter((t) => t.type === 'audio')} onPick={(id) => cmd({ type: 'aid', id })} />
      </div>
      <div className="col">
        <Section title="Sound" onReset={hidden(s, 'audio-delay') ? undefined : resets(s, 'audio-delay')}>
          <SliderRow label="Volume" min={0} max={s.maxVolume ?? 130} step={1} value={s.muted ? 0 : s.volume} text={(v) => `${Math.round(v)}%`} onChange={(v) => cmd({ type: 'volume', value: v })} onReset={() => cmd({ type: 'volume', value: 100 })} />
          {!hidden(s, 'audio-delay') && <Stepper label="Delay" value={p['audio-delay']} step={0.05} text={(v) => `${v > 0 ? '+' : ''}${Math.round(v * 1000)} ms`} onChange={(v) => set('audio-delay', v)} />}
        </Section>
        <Section title="Speed" onReset={resets(s, 'speed')}>
          <Seg label="Speed" value={String(p.speed)} options={[0.5, 0.75, 1, 1.25, 1.5, 2].map((v) => [String(v), `${v}×`])} onChange={(v) => set('speed', Number(v))} stretch />
        </Section>
      </div>
    </>
  );
}

/** Settings this player can't change are left out of the sheet (the web player has no deband, for example). */
const hidden = (s: OverlayState, prop: PlayerProp) => !!s.unsupported?.includes(prop);

const ASPECTS: [string, string, number][] = [
  ['-1', 'Auto', -1],
  ['16:9', '16:9', 16 / 9],
  ['4:3', '4:3', 4 / 3],
  ['2.35:1', '2.35', 2.35],
];

/** What upscaling is doing, on hover: "AMD FSR · 720p → 1440p" while it works. */
function upscalingHint(u: UpscalingState): string {
  if (!u.on) return 'Sharper picture when the video is smaller than the screen';
  if (u.blocked === 'hdr') return 'Not used for HDR video';
  if (u.blocked) return 'Not available for this video';
  if (u.active) return `AMD FSR · ${u.active.from[1]}p → ${u.active.to[1]}p`;
  return 'Works when the video is smaller than the screen';
}

/** On hover over the picture mode: what the chosen mode does, or why it can't. */
function pictureModeHint(m: PictureModeState): string {
  if (m.blocked === 'hdr') return 'HDR video is shown as it is';
  if (m.blocked) return 'Not available for this video';
  if (m.mode === 'vivid') return 'Richer color';
  if (m.mode === 'cinema') return 'Deeper shadows and midtones, like a TV’s movie mode';
  return 'The video as it was made';
}

/** The file as it is, or a smaller one that the server makes of it (electron/quality.ts). */
function QualityPicker({ q }: { q: QualityState }) {
  const option = (quality: Quality, main: string, sub?: string) => {
    const on = q.chosen === quality;
    return (
      <button key={quality} className={`opt ${on ? 'on' : ''}`} onClick={() => cmd({ type: 'quality', quality })} aria-pressed={on}>
        <Tick on={on} />
        <span className="opt-main">{main}</span>
        {sub && <span className="opt-sub">{sub}</span>}
      </button>
    );
  };
  return (
    <>
      <div className="col">
        <div className="opts">
          {option('auto', 'Auto', q.chosen === 'auto' && q.now ? `${limitName(q.now)} now` : undefined)}
          {option('original', 'Original', q.file)}
        </div>
        <div className="note">Auto plays the original, or something smaller when your connection can’t keep up. Your server converts it as you watch.</div>
      </div>
      <div className="col">
        <div className="opts sizes">{q.limits.map((l) => option(l.bitrate, limitName(l), rateName(l.bitrate)))}</div>
      </div>
    </>
  );
}

function Video({ s, onQuality }: { s: OverlayState; onQuality: () => void }) {
  const p = s.props;
  const q = s.quality;
  const n = Number(p['video-aspect-override']);
  const aspect = ASPECTS.find(([, , a]) => (a < 0 ? !(n > 0) : Math.abs(a - n) < 0.01))?.[0] ?? '-1';
  const deint = String(p.deinterlace) === 'yes' || (p.deinterlace as unknown) === true;
  const signed = (v: number) => (Math.round(v) === 0 ? '0' : `${v > 0 ? '+' : ''}${Math.round(v)}`);
  const levels = resets(s, 'brightness', 'contrast', 'saturation', 'gamma');
  const moded = !!s.pictureMode && s.pictureMode.mode !== 'standard';
  return (
    <>
      <div className="col">
        {q && <FurtherRow label="Quality" value={[qualityName(q.chosen), q.chosen === 'auto' && q.now && limitName(q.now)].filter(Boolean).join(' · ')} onClick={onQuality} />}
        <Section
          title="Picture"
          onReset={
            levels || moded
              ? () => {
                  levels?.();
                  if (moded) cmd({ type: 'picture-mode', mode: 'standard' });
                }
              : undefined
          }
        >
          {s.pictureMode && (
            <div className="row" title={pictureModeHint(s.pictureMode)}>
              <Seg
                label="Picture mode"
                value={s.pictureMode.mode}
                options={[
                  ['standard', 'Standard'],
                  ['vivid', 'Vivid'],
                  ['cinema', 'Cinema'],
                ]}
                onChange={(m) => cmd({ type: 'picture-mode', mode: m as PictureModeState['mode'] })}
                stretch
              />
            </div>
          )}
          <SliderRow label="Brightness" min={-50} max={50} step={1} origin={0} value={p.brightness} text={signed} onChange={(v) => set('brightness', v)} onReset={() => reset('brightness')} />
          <SliderRow label="Contrast" min={-50} max={50} step={1} origin={0} value={p.contrast} text={signed} onChange={(v) => set('contrast', v)} onReset={() => reset('contrast')} />
          <SliderRow label="Saturation" min={-100} max={100} step={1} origin={0} value={p.saturation} text={signed} onChange={(v) => set('saturation', v)} onReset={() => reset('saturation')} />
          {!hidden(s, 'gamma') && <SliderRow label="Gamma" min={-50} max={50} step={1} origin={0} value={p.gamma} text={signed} onChange={(v) => set('gamma', v)} onReset={() => reset('gamma')} />}
        </Section>
      </div>
      <div className="col">
        <Section title="Frame" onReset={resets(s, 'video-aspect-override', 'video-zoom', 'panscan')}>
          {!hidden(s, 'video-aspect-override') && (
            <div className="row">
              <Seg label="Aspect ratio" value={aspect} options={ASPECTS.map(([v, l]) => [v, l])} onChange={(v) => set('video-aspect-override', v)} stretch />
            </div>
          )}
          <SliderRow label="Zoom" min={-0.5} max={1} step={0.05} origin={0} value={p['video-zoom']} text={(v) => `${Math.round(Math.pow(2, v) * 100)}%`} onChange={(v) => set('video-zoom', v)} onReset={() => reset('video-zoom')} />
        </Section>
        <Section title="Processing">
          {!hidden(s, 'deband') && (
            <Row label="Deband" hint="Smooths bands in skies and shadows">
              <Switch label="Deband" on={!!p.deband} onChange={(v) => set('deband', v)} />
            </Row>
          )}
          {!hidden(s, 'deinterlace') && (
            <Row label="Deinterlace" hint="For TV and DVD sources">
              <Switch label="Deinterlace" on={deint} onChange={(v) => set('deinterlace', v ? 'yes' : 'no')} />
            </Row>
          )}
          {s.upscaling && (
            <Row label="Upscaling" hint={upscalingHint(s.upscaling)}>
              <Switch label="Upscaling" on={s.upscaling.on} onChange={(v) => cmd({ type: 'upscaling', on: v })} />
            </Row>
          )}
          <Row label="Statistics">
            <Switch label="Statistics" on={!!s.stats} onChange={() => cmd({ type: 'stats' })} />
          </Row>
        </Section>
      </div>
    </>
  );
}

// ---------------- Building blocks ----------------

/** `onReset` when there's something to reset. */
function Section({ title, onReset, children }: { title: string; onReset?: () => void; children: ReactNode }) {
  return (
    <section className="sec" aria-label={title}>
      <div className="sec-head">
        <span>{title}</span>
        {onReset && (
          <button className="reset" onClick={onReset} aria-label={`Reset ${title}`}>
            Reset
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

/** A setting. A wide row shows its hint under the label; a narrow one has no room beside its control
 *  (the hint would run under it), so there the hint shows on hover instead. */
function Row({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className="row" title={hint && !wide ? hint : undefined}>
      <div className={`row-label ${wide ? 'wide' : ''}`}>
        {label}
        {hint && wide && <small>{hint}</small>}
      </div>
      <div className="row-ctl">{children}</div>
    </div>
  );
}

/** A setting with a page of its own, further in. */
function FurtherRow({ label, value, css, onClick }: { label: string; value: string; css?: CSSProperties; onClick: () => void }) {
  return (
    <button className="row row-btn" onClick={onClick}>
      <span className="row-label">{label}</span>
      <span className="row-value" style={css}>
        {value}
      </span>
      <ChevronRight size={16} />
    </button>
  );
}

function SliderRow(props: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  origin?: number;
  text: (v: number) => string;
  onChange: (v: number) => void;
  onReset?: () => void;
}) {
  const v = Number(props.value) || 0;
  return (
    <div className="row">
      <div className="row-label">{props.label}</div>
      <Slider className="row-slider" label={props.label} valueText={props.text} value={v} min={props.min} max={props.max} step={props.step} origin={props.origin} onChange={props.onChange} onReset={props.onReset} />
      <div className="row-val">{props.text(v)}</div>
    </div>
  );
}

function Stepper({ label, value, step, text, onChange }: { label: string; value: number; step: number; text: (v: number) => string; onChange: (v: number) => void }) {
  const v = Number(value) || 0;
  const go = (d: number) => onChange(Math.round((v + d) * 1000) / 1000);
  return (
    <Row label={label}>
      <div className="stepper">
        <button className="step" onClick={() => go(-step)} aria-label={`Less ${label.toLowerCase()}`}>
          <MinusIcon size={16} />
        </button>
        <span>{text(v)}</span>
        <button className="step" onClick={() => go(step)} aria-label={`More ${label.toLowerCase()}`}>
          <PlusIcon size={16} />
        </button>
      </div>
    </Row>
  );
}

/** Several side by side to choose from. `label` says what, for screen readers. */
function Seg({ label, value, options, onChange, stretch, className = '' }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void; stretch?: boolean; className?: string }) {
  return (
    <div className={`seg ${stretch ? 'stretch' : ''} ${className}`} role="group" aria-label={label}>
      <Glide on={value} className="pill" />
      {options.map(([v, l]) => (
        <button key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)} aria-pressed={value === v}>
          {l}
        </button>
      ))}
    </div>
  );
}

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return <button className="switch" onClick={() => onChange(!on)} role="switch" aria-checked={on} aria-label={label} />;
}

/** Before a choice in a list: the tick, or its place. */
const Tick = ({ on }: { on: boolean }) => <span className="opt-check">{on && <CheckIcon size={16} />}</span>;

/** The tracks come first, right under the tab that names them. */
function TrackList({ label, tracks, onPick, offOption }: { label: string; tracks: TrackInfo[]; onPick: (id: number | 'no') => void; offOption?: boolean }) {
  const none = !tracks.some((t) => t.selected);
  if (!tracks.length && !offOption) return <div className="note">This video has no sound</div>;
  return (
    <div className="opts tracks" role="group" aria-label={label}>
      {offOption && (
        <button className={`opt ${none ? 'on' : ''}`} onClick={() => onPick('no')} aria-pressed={none}>
          <Tick on={none} />
          <span className="opt-main">Off</span>
        </button>
      )}
      {tracks.map((t, i) => {
        const l = trackLabel(t, i + 1);
        return (
          <button key={t.id} className={`opt ${t.selected ? 'on' : ''}`} onClick={() => onPick(t.id)} aria-pressed={!!t.selected}>
            <Tick on={!!t.selected} />
            <span className="opt-main">{l.main}</span>
            {l.extra && <span className="opt-sub">{l.extra}</span>}
          </button>
        );
      })}
    </div>
  );
}
