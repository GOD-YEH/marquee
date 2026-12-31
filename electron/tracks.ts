// Remembers the audio and subtitle tracks you chose for a show, and finds the
// same kind of track in its other episodes: same language first, then the same
// track title or subtitle format. Plain functions with no Electron or DOM
// imports, shared by the main process (next episode, playing from a list) and
// the detail page (so its pickers show what will actually play).

import { streamTrack } from './names';
import type { TrackInfo } from './types';

/** The fields of a Jellyfin MediaStream that matching looks at. */
export interface StreamInfo {
  Index: number;
  Type: string;
  Language?: string;
  Title?: string;
  Codec?: string;
  Channels?: number;
  IsForced?: boolean;
  /** Every sound is written down too, for people who can't hear it. */
  IsHearingImpaired?: boolean;
  IsExternal?: boolean;
}

/**
 * The track after the one that's on, for the keys that step through them. Subtitles go through "off"
 * (-1) too. Undefined when there's nothing to change to.
 */
export function trackAfter(tracks: TrackInfo[], now: number | undefined): number | undefined {
  if (!tracks.length) return undefined;
  const ids = tracks[0].type === 'sub' ? [-1, ...tracks.map((t) => t.id)] : tracks.map((t) => t.id);
  return ids.length < 2 ? undefined : ids[(ids.indexOf(now ?? -1) + 1) % ids.length];
}

/** Subtitles that are pictures. In a converted video the server draws them into the picture. */
const IMAGE_SUBS = new Set(['pgs', 'pgssub', 'hdmv_pgs_subtitle', 'dvdsub', 'dvd_subtitle', 'dvbsub', 'dvb_subtitle', 'vobsub', 'xsub']);
export const isImageSub = (codec?: string) => IMAGE_SUBS.has((codec || '').toLowerCase());

/** The sound and subtitles of a Jellyfin media source, for the player's lists. A track's `id` is the server's number for it. */
export function sourceTracks(source: any, audioIndex: number | undefined, subtitleIndex: number | undefined): TrackInfo[] {
  const streams: any[] = source?.MediaStreams || [];
  // With no choice made yet, the first sound track is what plays.
  const sound = audioIndex ?? streams.find((x) => x.Type === 'Audio')?.Index;
  return streams
    .filter((x) => x.Type === 'Audio' || x.Type === 'Subtitle')
    .map((x) => (x.Type === 'Audio' ? { id: x.Index, type: 'audio', ...streamTrack(x), selected: x.Index === sound } : { id: x.Index, type: 'sub', ...streamTrack(x), selected: x.Index === subtitleIndex }));
}

export interface AudioChoice {
  lang: string;
  title?: string;
}

export type SubChoice = { off: true } | { off?: false; lang: string; title?: string; codec?: string; forced?: boolean };

export interface TrackMemory {
  audio?: AudioChoice;
  sub?: SubChoice;
  /** When it last changed (ms), so the oldest shows are forgotten first. */
  at: number;
}

// Jellyfin mostly reports ISO 639-2 codes, but files also carry 639-1 codes or
// the other 639-2 spelling of the same language.
const SAME: Record<string, string> = {
  en: 'eng', ja: 'jpn', zh: 'chi', zho: 'chi', fr: 'fre', fra: 'fre', de: 'ger', deu: 'ger', es: 'spa', it: 'ita',
  ko: 'kor', pt: 'por', ru: 'rus', nl: 'dut', nld: 'dut', cs: 'cze', ces: 'cze', el: 'gre', ell: 'gre', ms: 'may',
  msa: 'may', ar: 'ara', hi: 'hin', sv: 'swe', no: 'nor', nb: 'nor', nob: 'nor', da: 'dan', fi: 'fin', pl: 'pol',
  tr: 'tur', th: 'tha', vi: 'vie', id: 'ind', he: 'heb', hu: 'hun', uk: 'ukr', ro: 'rum', ron: 'rum', fa: 'per',
  fas: 'per', sk: 'slo', slk: 'slo', is: 'ice', isl: 'ice', tl: 'tgl', fil: 'tgl',
};

/** A comparable language code; '' when unknown. */
export function langKey(code?: string) {
  const c = (code || '').trim().toLowerCase().split(/[-_]/)[0];
  if (!c || c === 'und') return '';
  return SAME[c] || c;
}

/** How many shows' choices are kept; the least recently changed go first. */
export const MAX_SHOWS = 300;

/**
 * The saved choices with a show's new audio and/or subtitle choice added. Parts
 * left undefined keep what was saved for the show before.
 */
export function withChoice(
  all: Record<string, TrackMemory> | undefined,
  seriesId: string,
  patch: { audio?: AudioChoice; sub?: SubChoice },
  now = Date.now(),
  max = MAX_SHOWS,
) {
  const next = { ...all };
  const mem: TrackMemory = { ...next[seriesId], at: now };
  if (patch.audio) mem.audio = patch.audio;
  if (patch.sub) mem.sub = patch.sub;
  next[seriesId] = mem;
  const ids = Object.keys(next);
  if (ids.length > max) for (const id of ids.sort((a, b) => next[a].at - next[b].at).slice(0, ids.length - max)) delete next[id];
  return next;
}

/** The tracks a video starts with: those picked for it, else what was chosen earlier in the same show, else the server's default. */
export function firstTracks(picked: { audioIndex?: number; subtitleIndex?: number }, source: any, memory?: Partial<TrackMemory>) {
  const streams: StreamInfo[] = source?.MediaStreams || [];
  return {
    audioIndex: picked.audioIndex ?? pickAudio(streams, memory?.audio) ?? (source?.DefaultAudioStreamIndex as number | undefined),
    subtitleIndex: picked.subtitleIndex ?? pickSub(streams, memory?.sub) ?? (source?.DefaultSubtitleStreamIndex as number | undefined) ?? -1,
  };
}

/** Jellyfin index of the audio track that matches `want`, or undefined to keep the server's default. */
export function pickAudio(streams: StreamInfo[], want?: AudioChoice): number | undefined {
  if (!want) return undefined;
  const same = streams.filter((s) => s.Type === 'Audio' && langKey(s.Language) === want.lang);
  return (same.find((s) => want.title && s.Title === want.title) ?? same[0])?.Index;
}

/** Tracks where someone talks over the film: its makers, or a voice that describes the picture. */
const TALKED_OVER = /comment|descri|narrat/i;

/**
 * The audio track to hear when the one at `index` isn't one the player `plays`: the same sound in
 * another form, so in the same language, and with the most channels. Undefined when there is none.
 */
export function standIn<T extends StreamInfo>(tracks: T[], index: number | undefined, plays: (t: T) => boolean): number | undefined {
  const wanted = tracks.find((t) => t.Index === index);
  if (!wanted) return undefined;
  const same = tracks.filter((t) => t !== wanted && langKey(t.Language) === langKey(wanted.Language) && !TALKED_OVER.test(t.Title || '') && plays(t));
  return same.sort((a, b) => (b.Channels || 0) - (a.Channels || 0))[0]?.Index;
}

/**
 * Which of the tracks a player `found` in a file is the one at `index`, given the file's tracks it
 * can play, in their order. -1 when that can't be told.
 */
export function placeInFile(found: { language?: string }[], tracks: StreamInfo[], index: number | undefined): number {
  const n = tracks.findIndex((t) => t.Index === index);
  if (n < 0 || found.length === tracks.length) return n;
  // It took fewer or more of them than expected: the language tells, when only one is in it.
  const lang = langKey(tracks[n].Language);
  const same = found.map((t) => langKey(t.language) === lang);
  const only = same.indexOf(true);
  return lang && only === same.lastIndexOf(true) && tracks.filter((t) => langKey(t.Language) === lang).length === 1 ? only : -1;
}

/** Jellyfin index of the matching subtitle track, -1 for "off", or undefined to keep the server's default. */
export function pickSub(streams: StreamInfo[], want?: SubChoice): number | undefined {
  if (!want) return undefined;
  if (want.off) return -1;
  const same = streams.filter((s) => s.Type === 'Subtitle' && langKey(s.Language) === want.lang && !!s.IsForced === !!want.forced);
  return (same.find((s) => want.title && s.Title === want.title) ?? same.find((s) => want.codec && s.Codec === want.codec) ?? same[0])?.Index;
}

/** Describes the audio track at `index`, to look for in other episodes. */
export function audioChoice(streams: StreamInfo[], index?: number): AudioChoice | undefined {
  const s = streams.find((x) => x.Type === 'Audio' && x.Index === index);
  return s ? { lang: langKey(s.Language), title: s.Title || undefined } : undefined;
}

/** Describes the subtitle track at `index` (-1 = off), to look for in other episodes. */
export function subChoice(streams: StreamInfo[], index?: number): SubChoice | undefined {
  if (index === -1) return { off: true };
  const s = streams.find((x) => x.Type === 'Subtitle' && x.Index === index);
  return s ? { lang: langKey(s.Language), title: s.Title || undefined, codec: s.Codec || undefined, forced: !!s.IsForced } : undefined;
}
