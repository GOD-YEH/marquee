// The player's sheet: subtitles, audio and video. It stands on the bar, as wide as that, and is as tall as what's in
// it; its tabs are at its foot, so they stay under the pointer. It's made of the app's own parts (docs/STANDARDS.md §4):
// the tabs, a menu's choices, the switch, and one slider for everything that slides.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode, type RefObject } from 'react';
import { PLAYER_DEFAULTS, type OverlayState, type PictureModeState, type PlayerProp, type QualityState, type TrackInfo, type UpscalingState } from '../../electron/types';
import { trackLabel } from '../../electron/names';
import { limitName, qualityName, rateName, type Quality } from '../../electron/quality';
import { CheckIcon, ChevronLeft, ChevronRight, CloseIcon, MinusIcon, PlusIcon } from '../components/Icons';
import { cmd, Slider } from './bits';
import { installedSubFonts, subFont, type SubFont } from './fonts';
import { useBackCloses } from '../back';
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
const changed = (s: OverlayState, ...props: PlayerProp[]) => props.some((p) => plain(s.props[p]) !== plain(PLAYER_DEFAULTS[p]));
/** What puts these back as they were, when one of them has been changed. */
const resets = (s: OverlayState, ...props: PlayerProp[]) => (changed(s, ...props) ? () => reset(...props) : undefined);
/** What a row says about the page behind it, so that nobody loses what they set there. */
const custom = (yes: boolean) => (yes ? 'Custom' : '');

const TABS: [Tab, string][] = [
  ['subtitles', 'Subtitles'],
  ['audio', 'Audio'],
  ['video', 'Video'],
];

/** The pages further in, each opened from a row: on a tab, or on the page it's `under`. */
type Page = 'appearance' | 'font' | 'quality' | 'tuning';
const PAGES: Record<Page, { title: string; under?: Page }> = {
  appearance: { title: 'Appearance' },
  font: { title: 'Font', under: 'appearance' },
  quality: { title: 'Quality' },
  tuning: { title: 'Fine Tuning' },
};

export default function SettingsPanel({
  s,
  tab,
  setTab,
  compact,
  onClose,
  onTall,
  stepBack,
  leaving,
}: {
  s: OverlayState;
  tab: Tab;
  setTab: (t: Tab) => void;
  /** The bar has no room for the volume, so it's here. */
  compact: boolean;
  onClose: () => void;
  /** How tall it is, or is about to be: the subtitles go above it. */
  onTall: (px: number) => void;
  /** Goes back a page, for Esc. False when there's none to go back from. */
  stepBack: MutableRefObject<() => boolean>;
  /** Closing: it fades away before it's gone. */
  leaving?: boolean;
}) {
  // A page further in, opened from a row (like a settings app). The next video may not have one.
  const [further, setPage] = useState<Page | null>(null);
  useEffect(() => setPage(null), [tab]);
  const page = further === 'quality' && !s.quality ? null : further;

  // What comes in slides from the side it's on: tabs lie side by side, and those pages are further in.
  const place = TABS.findIndex(([t]) => t === tab) + (page ? (PAGES[page].under ? 20 : 10) : 0);
  const was = useRef({ place, from: '' });
  if (was.current.place !== place) was.current = { place, from: place > was.current.place ? 'from-right' : 'from-left' };
  const ref = useRef<HTMLDivElement>(null);
  useGrow(ref, place, onTall);

  // With keys the focus goes along: to the chosen one of the page that opens, and back to the row that led there.
  const focus = useRef('');
  const goTo = (to: Page | null, on = '.opt.on') => {
    focus.current = ref.current?.querySelector(':focus-visible') ? on : '';
    setPage(to);
  };
  const back = () => goTo(PAGES[page!].under ?? null, `[data-to="${page}"]`);
  stepBack.current = () => !!page && (back(), true);
  useBackCloses(page, back);
  useLayoutEffect(() => {
    if (!focus.current) return;
    const body = ref.current!.querySelector<HTMLElement>('.sheet-body')!;
    const it = body.querySelector<HTMLElement>(focus.current) ?? body.querySelector<HTMLElement>('button, [tabindex]');
    it?.focus({ preventScroll: true });
    inSight(body, it);
    focus.current = '';
  }, [place]);

  return (
    <div ref={ref} className={`g sheet ${leaving ? 'leaving' : ''}`} data-glass="panel" onClick={(e) => e.stopPropagation()}>
      <div key={place} className={`sheet-body ${was.current.from}`}>
        {page === 'font' && <FontPicker current={String(s.props['sub-font'])} onPick={(f) => set('sub-font', f.family)} />}
        {page === 'quality' && <QualityPicker q={s.quality!} />}
        {page === 'appearance' && <Appearance s={s} open={goTo} />}
        {page === 'tuning' && <Tuning s={s} />}
        {!page && tab === 'subtitles' && <Subtitles s={s} open={goTo} />}
        {!page && tab === 'audio' && <Audio s={s} compact={compact} />}
        {!page && tab === 'video' && <Video s={s} open={goTo} />}
      </div>
      <div className="sheet-foot">
        {page ? (
          <>
            <button className="sheet-btn" onClick={back} title="Back">
              <ChevronLeft size={20} />
            </button>
            <div className="sheet-title">{PAGES[page].title}</div>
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

/** Scrolls what's longer than its place, so that this is in sight. */
function inSight(body: HTMLElement, it: HTMLElement | null) {
  for (let box = it?.parentElement; box && body.contains(box); box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight) continue;
    const [a, b] = [it!.getBoundingClientRect(), box.getBoundingClientRect()];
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
    inSight(body, body.querySelector('.opt.on'));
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

const APPEARANCE: PlayerProp[] = ['sub-font', 'sub-scale', 'sub-pos', 'sub-bold', 'sub-italic', 'sub-color', 'sub-border-style', 'sub-border-size', 'sub-shadow-offset', 'sub-ass-override'];

function Subtitles({ s, open }: { s: OverlayState; open: (p: Page) => void }) {
  return (
    <>
      <div className="col">
        <TrackList label="Subtitle track" tracks={s.tracks.filter((t) => t.type === 'sub')} offOption onPick={(id) => cmd({ type: 'sid', id })} />
      </div>
      <div className="col">
        <Delay s={s} prop="sub-delay" step={0.1} text={(v) => (v === 0 ? '0 s' : `${v > 0 ? '+' : ''}${v.toFixed(1)} s`)} />
        <FurtherRow to="appearance" label="Appearance" value={custom(changed(s, ...APPEARANCE))} open={open} />
      </div>
    </>
  );
}

/** How subtitles look. */
function Appearance({ s, open }: { s: OverlayState; open: (p: Page) => void }) {
  const p = s.props;
  const color = String(p['sub-color']).replace('#', '').slice(-6).toUpperCase();
  const font = subFont(String(p['sub-font']));
  return (
    <>
      <div className="col">
        {/* Another file has other subtitles, so these stay with the title. */}
        <Section title={s.ofShow ? 'This Show' : 'This Movie'} onReset={resets(s, 'sub-scale', 'sub-pos')}>
          <SliderRow label="Size" min={0.5} max={2} step={0.05} value={p['sub-scale']} text={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set('sub-scale', v)} onReset={() => reset('sub-scale')} />
          <SliderRow label="Position" min={50} max={100} step={1} value={p['sub-pos']} text={(v) => (v >= 100 ? 'Bottom' : `${Math.round(100 - v)}% up`)} onChange={(v) => set('sub-pos', v)} onReset={() => reset('sub-pos')} />
        </Section>
        <Section title="Text" onReset={resets(s, 'sub-font', 'sub-bold', 'sub-italic')}>
          <FurtherRow to="font" label="Font" value={font?.label ?? (String(p['sub-font']) || 'Default')} css={font?.css} open={open} />
          <div className="pair">
            <Row label="Bold">
              <Switch label="Bold" on={!!p['sub-bold']} onChange={(v) => set('sub-bold', v)} />
            </Row>
            <Row label="Italic">
              <Switch label="Italic" on={!!p['sub-italic']} onChange={(v) => set('sub-italic', v)} />
            </Row>
          </div>
        </Section>
      </div>
      <div className="col">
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
          {!hidden(s, 'sub-ass-override') && (
            <Row label="Styled subtitles too" hint="Anime (ASS) has a look of its own" wide>
              <Switch label="Styled subtitles too" on={p['sub-ass-override'] === 'force'} onChange={(v) => set('sub-ass-override', v ? 'force' : 'scale')} />
            </Row>
          )}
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
        <div className="note">Plain subtitles (SRT) use this font. Anime (ASS) subtitles keep their own unless “Styled subtitles too” is on.</div>
      </div>
      <div className="col">{(['Chinese', 'Japanese', 'Korean'] as const).map(group)}</div>
    </>
  );
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

function Audio({ s, compact }: { s: OverlayState; compact: boolean }) {
  const most = s.maxVolume ?? 130;
  const speed = Math.round(Number(s.props.speed) * 100) / 100;
  const to = (v?: number) => (v ? () => set('speed', v) : undefined);
  return (
    <>
      <div className="col">
        <TrackList label="Audio track" tracks={s.tracks.filter((t) => t.type === 'audio')} onPick={(id) => cmd({ type: 'aid', id })} />
      </div>
      <div className="col">
        {/* The bar has a slider for it too, up to what's normal. */}
        {(compact || most > 100) && (
          <SliderRow label="Volume" min={0} max={most} step={1} value={s.muted ? 0 : s.volume} text={(v) => `${Math.round(v)}%`} onChange={(v) => cmd({ type: 'volume', value: v })} onReset={() => cmd({ type: 'volume', value: 100 })} />
        )}
        {!hidden(s, 'audio-delay') && <Delay s={s} prop="audio-delay" step={0.05} text={(v) => `${v > 0 ? '+' : ''}${Math.round(v * 1000)} ms`} />}
        <Stepper label="Speed" text={`${speed}×`} less={to(SPEEDS.filter((v) => v < speed).pop())} more={to(SPEEDS.find((v) => v > speed))} onReset={resets(s, 'speed')} />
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

const TUNING: PlayerProp[] = ['brightness', 'contrast', 'saturation', 'gamma', 'video-aspect-override', 'video-zoom', 'panscan', 'deband', 'deinterlace'];

function Video({ s, open }: { s: OverlayState; open: (p: Page) => void }) {
  const q = s.quality;
  return (
    <>
      <div className="col">
        {q && <FurtherRow to="quality" label="Quality" value={[qualityName(q.chosen), q.chosen === 'auto' && q.now && limitName(q.now)].filter(Boolean).join(' · ')} open={open} />}
        {s.pictureMode && (
          <Row label="Picture" hint={pictureModeHint(s.pictureMode)} fill>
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
          </Row>
        )}
      </div>
      <div className="col">
        <Row label="Statistics">
          <Switch label="Statistics" on={!!s.stats} onChange={() => cmd({ type: 'stats' })} />
        </Row>
        <FurtherRow to="tuning" label="Fine Tuning" value={custom(changed(s, ...TUNING) || s.upscaling?.on === false)} open={open} />
      </div>
    </>
  );
}

/** What few need, and seldom: the picture's levels, how it fits, and what's done to it. */
function Tuning({ s }: { s: OverlayState }) {
  const p = s.props;
  const n = Number(p['video-aspect-override']);
  const aspect = ASPECTS.find(([, , a]) => (a < 0 ? !(n > 0) : Math.abs(a - n) < 0.01))?.[0] ?? '-1';
  const deint = String(p.deinterlace) === 'yes' || (p.deinterlace as unknown) === true;
  const signed = (v: number) => (Math.round(v) === 0 ? '0' : `${v > 0 ? '+' : ''}${Math.round(v)}`);
  const level = (label: string, prop: 'brightness' | 'contrast' | 'saturation' | 'gamma', most = 50) =>
    !hidden(s, prop) && <SliderRow label={label} min={-most} max={most} step={1} origin={0} value={p[prop]} text={signed} onChange={(v) => set(prop, v)} onReset={() => reset(prop)} />;
  return (
    <>
      <div className="col">
        <Section title="Picture" onReset={resets(s, 'brightness', 'contrast', 'saturation', 'gamma')}>
          {level('Brightness', 'brightness')}
          {level('Contrast', 'contrast')}
          {level('Saturation', 'saturation', 100)}
          {level('Gamma', 'gamma')}
        </Section>
      </div>
      <div className="col">
        <Section title="Frame" onReset={resets(s, 'video-aspect-override', 'video-zoom', 'panscan')}>
          {!hidden(s, 'video-aspect-override') && (
            <Row label="Aspect" hint="The picture’s aspect ratio" fill>
              <Seg label="Aspect ratio" value={aspect} options={ASPECTS.map(([v, l]) => [v, l])} onChange={(v) => set('video-aspect-override', v)} stretch />
            </Row>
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
        </Section>
      </div>
    </>
  );
}

// ---------------- Building blocks ----------------

/** Puts things back as they were. Only there when something has been changed. */
const Reset = ({ of, onClick }: { of: string; onClick?: () => void }) =>
  onClick ? (
    <button className="reset" onClick={onClick} aria-label={`Reset ${of}`}>
      Reset
    </button>
  ) : null;

function Section({ title, onReset, children }: { title: string; onReset?: () => void; children: ReactNode }) {
  return (
    <section className="sec" aria-label={title}>
      <div className="sec-head">
        <span>{title}</span>
        <Reset of={title} onClick={onReset} />
      </div>
      {children}
    </section>
  );
}

/** A setting. A wide row shows its hint under the label; a narrow one has no room beside its control
 *  (the hint would run under it), so there the hint shows on hover instead. `fill`: the control has all
 *  the room there is. */
function Row({ label, hint, wide, fill, onReset, children }: { label: string; hint?: string; wide?: boolean; fill?: boolean; onReset?: () => void; children: ReactNode }) {
  return (
    <div className="row" title={hint && !wide ? hint : undefined}>
      <div className={`row-label ${wide ? 'wide' : ''}`}>
        {label}
        {hint && wide && <small>{hint}</small>}
      </div>
      <Reset of={label} onClick={onReset} />
      <div className={`row-ctl ${fill ? 'fill' : ''}`}>{children}</div>
    </div>
  );
}

/** A setting with a page of its own, further in. */
function FurtherRow({ to, label, value, css, open }: { to: Page; label: string; value: string; css?: CSSProperties; open: (to: Page) => void }) {
  return (
    <button className="row row-btn" data-to={to} onClick={() => open(to)}>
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
      <div className="row-label even">{props.label}</div>
      <Slider className="row-slider" label={props.label} valueText={props.text} value={v} min={props.min} max={props.max} step={props.step} origin={props.origin} onChange={props.onChange} onReset={props.onReset} />
      <div className="row-val">{props.text(v)}</div>
    </div>
  );
}

/** Less and more, with how much there is between them. One that's missing is at its end. */
function Stepper({ label, text, less, more, onReset }: { label: string; text: string; less?: () => void; more?: () => void; onReset?: () => void }) {
  return (
    <Row label={label} onReset={onReset}>
      <div className="stepper">
        <button className="step" onClick={less} disabled={!less} aria-label={`Less ${label.toLowerCase()}`}>
          <MinusIcon size={16} />
        </button>
        <span>{text}</span>
        <button className="step" onClick={more} disabled={!more} aria-label={`More ${label.toLowerCase()}`}>
          <PlusIcon size={16} />
        </button>
      </div>
    </Row>
  );
}

/** How much later the subtitles or the sound come, or sooner. */
function Delay({ s, prop, step, text }: { s: OverlayState; prop: 'sub-delay' | 'audio-delay'; step: number; text: (v: number) => string }) {
  const v = Number(s.props[prop]) || 0;
  const by = (d: number) => () => set(prop, Math.round((v + d) * 1000) / 1000);
  return <Stepper label="Delay" text={text(v)} less={by(-step)} more={by(step)} onReset={resets(s, prop)} />;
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
