// What's in a file, named the way people know it: languages, codecs, channels and tracks. Plain
// functions with no Electron or DOM imports, shared by the pages, the player's controls and both
// players. Android has the same ones (core, Names.kt).
import type { PictureModeState, TrackInfo } from './types';

/** Three-letter codes from before the ones Intl reads. Many files still have them. */
const OLD_LANGUAGES: Record<string, string> = {
  alb: 'sq', arm: 'hy', baq: 'eu', bur: 'my', chi: 'zh', cze: 'cs', dut: 'nl', fre: 'fr', geo: 'ka', ger: 'de',
  gre: 'el', ice: 'is', mac: 'mk', mao: 'mi', may: 'ms', per: 'fa', rum: 'ro', slo: 'sk', tib: 'bo', wel: 'cy',
};
/** Codes that say there's no one language. "Undetermined" says nothing at all, so the track goes by its name or number. */
const NOT_LANGUAGES: Record<string, string> = { und: '', mis: '', qaa: 'Original', mul: 'Several languages', zxx: 'No words' };

let english: Intl.DisplayNames | undefined;

/** "Japanese" for "jpn" or "ja". A code nobody knows stays as it is, in capitals. */
export function languageName(code?: string): string {
  const c = (code ?? '').trim().toLowerCase().replaceAll('_', '-');
  if (!c || c in NOT_LANGUAGES) return NOT_LANGUAGES[c] ?? '';
  try {
    // "Portuguese (Brazil)", as Android says it.
    english ??= new Intl.DisplayNames(['en'], { type: 'language', languageDisplay: 'standard', fallback: 'none' });
    return english.of(OLD_LANGUAGES[c] ?? c) ?? c.toUpperCase();
  } catch {
    return c.toUpperCase(); // not a language code at all
  }
}

const CODECS: Record<string, string> = {
  h264: 'H.264', avc: 'H.264', avc1: 'H.264', h265: 'HEVC', hvc1: 'HEVC', hev1: 'HEVC', vc1: 'VC-1', wmv3: 'WMV', prores: 'ProRes', theora: 'Theora',
  mpeg1video: 'MPEG-1', mpeg2video: 'MPEG-2', mpeg4: 'MPEG-4', msmpeg4v3: 'MPEG-4',
  ac3: 'DD', eac3: 'DD+', truehd: 'TrueHD', opus: 'Opus', vorbis: 'Vorbis', wmav2: 'WMA', wmapro: 'WMA', wmalossless: 'WMA',
  subrip: 'SRT', webvtt: 'VTT', hdmv_pgs_subtitle: 'PGS', pgssub: 'PGS', dvd_subtitle: 'VobSub', dvdsub: 'VobSub', dvb_subtitle: 'DVB', dvbsub: 'DVB',
  mov_text: 'Text', tx3g: 'Text', eia_608: 'CC', cc_dec: 'CC',
};

/** "DD+", "TrueHD Atmos", "DTS-HD MA", "HEVC", "SRT": a codec, with what its profile adds to a soundtrack. */
export function codecName(codec?: string, profile?: string): string {
  const c = (codec ?? '').trim().toLowerCase();
  const p = (profile ?? '').toLowerCase();
  if (!c) return '';
  if (c.startsWith('pcm')) return 'PCM';
  if (c === 'dts' || c === 'dca') return p.includes('dts:x') ? 'DTS:X' : p.includes('hd ma') ? 'DTS-HD MA' : p.includes('hd') ? 'DTS-HD' : 'DTS';
  const name = CODECS[c] ?? c.toUpperCase();
  return p.includes('atmos') ? `${name} Atmos` : name;
}

/** "4K", "1080p", "720p" or "SD", by how wide a picture is: a film in cinema format has fewer lines than its size is called. */
export const sizeName = (width?: number): string => (!width ? '' : width >= 3800 ? '4K' : width >= 1900 ? '1080p' : width >= 1260 ? '720p' : 'SD');

/** "5.1" for six channels. */
export function channelsName(n?: number): string {
  if (!n || n < 1) return '';
  return n >= 8 ? '7.1' : (['', 'Mono', 'Stereo', '2.1', '4.0', '5.0', '5.1', '6.1'][n] ?? '');
}

/** A subtitle file named after itself, which says nothing about the track. */
const SUBTITLE_FILE = /^[\w\-. ]+\.(srt|ass|ssa|vtt|sub|sup|idx|smi|txt)$/i;

/**
 * A track in a list: its language or name, and beside it what tells it from the others. `number`
 * stands in for a track with neither: "Track 2".
 */
export function trackLabel(t: Omit<TrackInfo, 'id' | 'type'>, number: number): { main: string; extra: string } {
  const named = t.title?.trim() ?? '';
  const main = languageName(t.lang) || named || `Track ${number}`;
  const title = named !== main && !SUBTITLE_FILE.test(named) ? named : '';
  // What the title says already isn't said again. "DD" isn't in "Add-on", so whole words only.
  const said = (word: string) => new RegExp(`(^|[^a-z0-9])${word.replace(/[^\w ]/g, '\\$&')}($|[^a-z0-9])`, 'i').test(title);
  const tech = [...codecName(t.codec, t.profile).split(/ (?=Atmos$)/), channelsName(t.channels)].filter((w) => w && !said(w)).join(' ');
  const marks = [t.sdh && !said('SDH') && 'SDH', t.forced && !said('forced') && 'Forced', t.external && !said('external') && 'External'];
  return { main, extra: [title, tech, ...marks].filter(Boolean).join(' · ') };
}

/** The same in one piece: "English · DD+ 5.1". */
export function trackLine(t: Omit<TrackInfo, 'id' | 'type'>, number: number): string {
  const { main, extra } = trackLabel(t, number);
  return extra ? `${main} · ${extra}` : main;
}

/** What the player says when a key changes the track: "Subtitles: English", with more when two would read the same. */
export function trackNotice(tracks: TrackInfo[], id: number | undefined): string {
  const i = tracks.findIndex((t) => t.id === id);
  if (i < 0) return 'Subtitles off';
  const names = tracks.map((t, n) => trackLabel(t, n + 1).main);
  const alone = names.filter((n) => n === names[i]).length === 1;
  return `${tracks[i].type === 'audio' ? 'Audio' : 'Subtitles'}: ${alone ? names[i] : trackLine(tracks[i], i + 1)}`;
}

/** A Jellyfin MediaStream, in the terms of a player's track. */
export function streamTrack(s: any): Omit<TrackInfo, 'id' | 'type'> {
  return {
    title: s.Title || undefined,
    lang: s.Language || undefined,
    codec: s.Codec || undefined,
    profile: s.Profile || undefined,
    channels: s.Channels || undefined,
    external: !!s.IsExternal,
    forced: !!s.IsForced,
    sdh: !!s.IsHearingImpaired,
  };
}

// ---------- The statistics box: what both players say in the same words ----------

/** "DD+ · 5.1 · English", for a soundtrack as Jellyfin lists it. */
export const soundLine = (stream: any): string => [codecName(stream.Codec, stream.Profile), channelsName(stream.Channels), languageName(stream.Language)].filter(Boolean).join(' · ');

/** "MKV · 8.2 Mbps", for a Jellyfin media source. */
/** The kind of HDR in a file's picture, or nothing for a plain one: "HDR10", "Dolby Vision (HDR10)". */
export function rangeName(v?: { VideoRange?: string; VideoRangeType?: string }): string {
  const type = (v?.VideoRangeType ?? '').toUpperCase();
  const other = type.includes('HDR10PLUS') ? 'HDR10+' : /HDR10|HLG/.exec(type)?.[0];
  if (type.startsWith('DOVI') && type !== 'DOVIINVALID') return other ? `Dolby Vision (${other})` : 'Dolby Vision';
  return other ?? (/^HDR$/i.test(v?.VideoRange ?? '') ? 'HDR' : '');
}

/** "23.976 fps" or "60 Hz", or nothing when it isn't known. */
export const rateLine = (n: unknown, unit: string) => (typeof n === 'number' && n > 0 ? `${Number(n.toFixed(3))} ${unit}` : '');

/**
 * The picture, for the statistics: its `size` now and what the file has, or, when the server `made` another out of it,
 * what it was made from. `fps` and `range` are what the player itself knows of them, which goes first.
 */
export function pictureLine(size: string | undefined, v: any, made: boolean, { fps = v?.RealFrameRate || v?.AverageFrameRate, range = rangeName(v) }: { fps?: number; range?: string } = {}): string {
  const codec = codecName(v?.Codec);
  const parts = made ? [size, rateLine(fps, 'fps'), v && `source ${[codec, v.Width && `${v.Width}×${v.Height}`, rangeName(v)].filter(Boolean).join(' ')}`] : [size, codec, rateLine(fps, 'fps'), range];
  return parts.filter(Boolean).join(' · ') || 'None';
}

export const fileLine = (source: any): string =>
  [source.Container?.toUpperCase(), source.Bitrate ? `${(source.Bitrate / 1e6).toFixed(1)} Mbps` : ''].filter(Boolean).join(' · ') || 'Unknown';

export function pictureModeLine(m: PictureModeState): string {
  const name = { standard: 'Standard', vivid: 'Vivid', cinema: 'Cinema' }[m.mode];
  if (m.blocked === 'hdr') return `${name}, not used for HDR video`;
  if (m.blocked) return `${name}, not available for this video`;
  return name;
}
