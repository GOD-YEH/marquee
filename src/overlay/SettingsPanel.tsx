// Player settings sheet: subtitles, audio and video adjustments. Built from the
// same few parts as the control bar (Slider, segmented control, switch, icon
// buttons) so everything shares one look.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { OverlayState, PictureModeState, PlayerProp, TrackInfo, UpscalingState } from '../../electron/types';
import { cmd, Slider, trackLabel } from './bits';
import { installedSubFonts, subFont, type SubFont } from './fonts';
import { I, Ico } from './icons';
import { Glide } from '../motion';

export type Tab = 'subtitles' | 'audio' | 'video';

const set = (prop: PlayerProp, value: number | string | boolean) => cmd({ type: 'set', prop, value });
const reset = (...props: PlayerProp[]) => cmd({ type: 'reset', props });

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
  leaving,
}: {
  s: OverlayState;
  tab: Tab;
  setTab: (t: Tab) => void;
  onClose: () => void;
  /** Closing: it fades away before it's gone. */
  leaving?: boolean;
}) {
  // Drill-in page inside the sheet (like a settings app): currently only the font list.
  const [page, setPage] = useState<'main' | 'font'>('main');
  useEffect(() => setPage('main'), [tab]);

  // What comes in slides from the side it's on: tabs lie side by side, and the font list is further in.
  const place = TABS.findIndex(([t]) => t === tab) + (page === 'font' ? 10 : 0);
  const was = useRef({ place, from: '' });
  if (was.current.place !== place) was.current = { place, from: place > was.current.place ? 'from-right' : 'from-left' };

  return (
    <div className={`g sheet ${leaving ? 'leaving' : ''}`} data-glass="panel" onClick={(e) => e.stopPropagation()}>
      <div className="sheet-head">
        {page === 'font' ? (
          <>
            <button className="ib sm" onClick={() => setPage('main')} title="Back">
              <Ico svg={I.chevronLeft} size={18} />
            </button>
            <div className="sheet-title">Font</div>
          </>
        ) : (
          <Seg value={tab} options={TABS} onChange={(t) => setTab(t as Tab)} stretch />
        )}
        <button className="ib sm" onClick={onClose} title="Close">
          <Ico svg={I.dismiss} size={16} />
        </button>
      </div>
      <div key={place} className={`sheet-body ${was.current.from}`}>
        {page === 'font' && <FontPicker current={String(s.props['sub-font'])} onPick={(f) => set('sub-font', f.family)} />}
        {page === 'main' && tab === 'subtitles' && <Subtitles s={s} onFont={() => setPage('font')} />}
        {page === 'main' && tab === 'audio' && <Audio s={s} />}
        {page === 'main' && tab === 'video' && <Video s={s} />}
      </div>
    </div>
  );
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
      <Section title="Track">
        <TrackList tracks={s.tracks.filter((t) => t.type === 'sub')} offOption onPick={(id) => cmd({ type: 'sid', id })} />
      </Section>
      <Section title="Text" onReset={() => reset('sub-font', 'sub-scale', 'sub-bold', 'sub-italic')}>
        <button className="row row-btn" onClick={onFont}>
          <div className="row-label">
            <span>Font</span>
          </div>
          <span className="row-value" style={font?.css}>
            {font?.label ?? (String(p['sub-font']) || 'Default')}
          </span>
          <Ico svg={I.chevronRight} size={16} />
        </button>
        <SliderRow label="Size" min={0.5} max={2} step={0.05} value={p['sub-scale']} text={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set('sub-scale', v)} onReset={() => reset('sub-scale')} />
        <Row label="Bold">
          <Switch label="Bold" on={!!p['sub-bold']} onChange={(v) => set('sub-bold', v)} />
        </Row>
        <Row label="Italic">
          <Switch label="Italic" on={!!p['sub-italic']} onChange={(v) => set('sub-italic', v)} />
        </Row>
      </Section>
      <Section title="Style" onReset={() => reset('sub-color', 'sub-border-style', 'sub-border-size', 'sub-shadow-offset', 'sub-pos')}>
        <Row label="Color">
          <div className="swatches">
            {SUB_COLORS.map(([c, name]) => (
              <button key={c} className={`swatch ${color === c ? 'on' : ''}`} style={{ background: `#${c}` }} onClick={() => set('sub-color', `#${c}`)} title={name} aria-label={name} aria-pressed={color === c} />
            ))}
          </div>
        </Row>
        <Row label="Background">
          <Seg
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
        <SliderRow label="Position" min={50} max={100} step={1} value={p['sub-pos']} text={(v) => (v >= 100 ? 'Bottom' : `${Math.round(100 - v)}% up`)} onChange={(v) => set('sub-pos', v)} onReset={() => reset('sub-pos')} />
      </Section>
      {!hidden(s, 'sub-ass-override') && (
        <Section title="Styled subtitles">
          <Row label="Use my style" hint="Apply these settings to anime (ASS) subtitles too" wide>
            <Switch label="Use my style" on={p['sub-ass-override'] === 'force'} onChange={(v) => set('sub-ass-override', v ? 'force' : 'scale')} />
          </Row>
        </Section>
      )}
      <Section title="Timing" onReset={() => reset('sub-delay')}>
        <Stepper label="Delay" value={p['sub-delay']} step={0.1} text={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} s`} onChange={(v) => set('sub-delay', v)} />
      </Section>
    </>
  );
}

/** Installed subtitle fonts, each previewed in its own typeface, grouped by script. */
function FontPicker({ current, onPick }: { current: string; onPick: (f: SubFont) => void }) {
  const fonts = useMemo(() => installedSubFonts(), []);
  const groups = (['Standard', 'Chinese', 'Japanese', 'Korean'] as const).map((g) => [g, fonts.filter((x) => x.group === g)] as const);
  return (
    <>
      {groups.map(([g, list]) =>
        list.length ? (
          <Section key={g} title={g}>
            <div className="opts tall">
              {list.map((sf) => (
                <button key={sf.family} className={`opt ${current === sf.family ? 'on' : ''}`} onClick={() => onPick(sf)} aria-pressed={current === sf.family}>
                  <span className="opt-check">{current === sf.family && <Ico svg={I.checkmark} size={16} />}</span>
                  <span className="opt-main font-name" style={sf.css}>
                    {sf.label ?? sf.family}
                  </span>
                  <span className="opt-sample" style={sf.css}>
                    {sf.sample}
                  </span>
                </button>
              ))}
            </div>
          </Section>
        ) : null,
      )}
      <div className="note">Plain subtitles (SRT) use this font. Anime (ASS) subtitles keep their own fonts unless “Use my style” is on.</div>
    </>
  );
}

function Audio({ s }: { s: OverlayState }) {
  const p = s.props;
  return (
    <>
      <Section title="Track">
        <TrackList tracks={s.tracks.filter((t) => t.type === 'audio')} onPick={(id) => cmd({ type: 'aid', id })} />
      </Section>
      <Section title="Sound">
        <SliderRow label="Volume" min={0} max={s.maxVolume ?? 130} step={1} value={s.muted ? 0 : s.volume} text={(v) => `${Math.round(v)}%`} onChange={(v) => cmd({ type: 'volume', value: v })} onReset={() => cmd({ type: 'volume', value: 100 })} />
      </Section>
      {!hidden(s, 'audio-delay') && (
        <Section title="Timing" onReset={() => reset('audio-delay')}>
          <Stepper label="Delay" value={p['audio-delay']} step={0.05} text={(v) => `${v > 0 ? '+' : ''}${Math.round(v * 1000)} ms`} onChange={(v) => set('audio-delay', v)} />
        </Section>
      )}
      <Section title="Speed" onReset={() => reset('speed')}>
        <Seg value={String(p.speed)} options={[0.5, 0.75, 1, 1.25, 1.5, 2].map((v) => [String(v), `${v}×`])} onChange={(v) => set('speed', Number(v))} stretch />
      </Section>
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
  if (m.mode === 'vivid') return 'Richer colour, like Infuse on a wide-colour screen';
  if (m.mode === 'cinema') return 'Deeper shadows and midtones, like a TV’s movie mode';
  return 'The video as it was made';
}

function Video({ s }: { s: OverlayState }) {
  const p = s.props;
  const n = Number(p['video-aspect-override']);
  const aspect = ASPECTS.find(([, , a]) => (a < 0 ? !(n > 0) : Math.abs(a - n) < 0.01))?.[0] ?? '-1';
  const deint = String(p.deinterlace) === 'yes' || (p.deinterlace as unknown) === true;
  const signed = (v: number) => (Math.round(v) === 0 ? '0' : `${v > 0 ? '+' : ''}${Math.round(v)}`);
  return (
    <>
      <Section
        title="Picture"
        onReset={() => {
          reset('brightness', 'contrast', 'saturation', 'gamma');
          if (s.pictureMode && s.pictureMode.mode !== 'standard') cmd({ type: 'picture-mode', mode: 'standard' });
        }}
      >
        {s.pictureMode && (
          <>
            <Row label="Mode" hint={pictureModeHint(s.pictureMode)}>
              <Seg
                value={s.pictureMode.mode}
                options={[
                  ['standard', 'Standard'],
                  ['vivid', 'Vivid'],
                  ['cinema', 'Cinema'],
                ]}
                onChange={(m) => cmd({ type: 'picture-mode', mode: m as PictureModeState['mode'] })}
              />
            </Row>
          </>
        )}
        <SliderRow label="Brightness" min={-50} max={50} step={1} origin={0} value={p.brightness} text={signed} onChange={(v) => set('brightness', v)} onReset={() => reset('brightness')} />
        <SliderRow label="Contrast" min={-50} max={50} step={1} origin={0} value={p.contrast} text={signed} onChange={(v) => set('contrast', v)} onReset={() => reset('contrast')} />
        <SliderRow label="Saturation" min={-100} max={100} step={1} origin={0} value={p.saturation} text={signed} onChange={(v) => set('saturation', v)} onReset={() => reset('saturation')} />
        {!hidden(s, 'gamma') && <SliderRow label="Gamma" min={-50} max={50} step={1} origin={0} value={p.gamma} text={signed} onChange={(v) => set('gamma', v)} onReset={() => reset('gamma')} />}
      </Section>
      <Section title="Frame" onReset={() => reset('video-aspect-override', 'video-zoom', 'panscan')}>
        {!hidden(s, 'video-aspect-override') && (
          <Row label="Aspect">
            <Seg value={aspect} options={ASPECTS.map(([v, l]) => [v, l])} onChange={(v) => set('video-aspect-override', v)} />
          </Row>
        )}
        <SliderRow label="Zoom" min={-0.5} max={1} step={0.05} origin={0} value={p['video-zoom']} text={(v) => `${Math.round(Math.pow(2, v) * 100)}%`} onChange={(v) => set('video-zoom', v)} onReset={() => reset('video-zoom')} />
      </Section>
      <Section title="Processing">
        {!hidden(s, 'deband') && (
          <Row label="Deband" hint="Smooths colour banding">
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
          <button className="chip" onClick={() => cmd({ type: 'stats' })}>
            {s.stats ? 'Hide' : 'Show'}
          </button>
        </Row>
      </Section>
    </>
  );
}

// ---------------- Building blocks ----------------

function Section({ title, onReset, children }: { title: string; onReset?: () => void; children: ReactNode }) {
  return (
    <section className="sec">
      <div className="sec-head">
        <span>{title}</span>
        {onReset && (
          <button className="link" onClick={onReset}>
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
        <span>{label}</span>
        {hint && wide && <small>{hint}</small>}
      </div>
      <div className="row-ctl">{children}</div>
    </div>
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
      <div className="row-label">
        <span>{props.label}</span>
      </div>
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
        <button className="ib sm" onClick={() => go(-step)} aria-label={`Less ${label.toLowerCase()}`}>
          <Ico svg={I.subtract} size={16} />
        </button>
        <span>{text(v)}</span>
        <button className="ib sm" onClick={() => go(step)} aria-label={`More ${label.toLowerCase()}`}>
          <Ico svg={I.add} size={16} />
        </button>
      </div>
    </Row>
  );
}

function Seg({ value, options, onChange, stretch }: { value: string; options: [string, string][]; onChange: (v: string) => void; stretch?: boolean }) {
  return (
    <div className={`seg ${stretch ? 'stretch' : ''}`}>
      <Glide on={value} />
      {options.map(([v, l]) => (
        <button key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)} aria-pressed={value === v}>
          {l}
        </button>
      ))}
    </div>
  );
}

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return <button className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} role="switch" aria-checked={on} aria-label={label} />;
}

function TrackList({ tracks, onPick, offOption }: { tracks: TrackInfo[]; onPick: (id: number | 'no') => void; offOption?: boolean }) {
  const none = !tracks.some((t) => t.selected);
  if (!tracks.length && !offOption) return <div className="note">No tracks</div>;
  return (
    <div className="opts">
      {offOption && (
        <button className={`opt ${none ? 'on' : ''}`} onClick={() => onPick('no')} aria-pressed={none}>
          <span className="opt-check">{none && <Ico svg={I.checkmark} size={16} />}</span>
          <span className="opt-main">Off</span>
        </button>
      )}
      {tracks.map((t) => {
        const l = trackLabel(t);
        return (
          <button key={t.id} className={`opt ${t.selected ? 'on' : ''}`} onClick={() => onPick(t.id)} aria-pressed={!!t.selected}>
            <span className="opt-check">{t.selected && <Ico svg={I.checkmark} size={16} />}</span>
            <span className="opt-main">{l.main}</span>
            {l.extra && <span className="opt-sub">{l.extra}</span>}
          </button>
        );
      })}
    </div>
  );
}
