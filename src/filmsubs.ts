// The subtitles inside a video's file, read from there a few lines at a time. The index of the file (film.ts) says where
// each line is, so a line takes a small piece of the file, and they're here about as soon as the picture is. The server
// would have to read the whole file first, which takes it minutes with a large one.
//
// Files whose index leaves the subtitles out have none here: finding a line in those means reading all before it.
import {
  BLOCK, box, boxAt, boxes, codecOf, element, elements, first, GROUP, GROUPED, join, kindOf, matroska, movie, number, Pieces, placesOf, samplesOf, tagOf, u16, unpacking, unsigned, value,
  whole, type Box, type Element, type Matroska, type Read,
} from './film';
import { NoParts } from './parts';

/** Something a subtitle track says: from when to when it shows, in seconds, and what the file has for it. */
export interface Line {
  start: number;
  end: number;
  said: string;
}

export interface SubtitleTrack {
  /** Words with a few tags (SRT, WebVTT), or styled lines (ASS), as Matroska keeps those: "ReadOrder,Layer,Style,…". */
  kind: 'words' | 'ass';
  /** What the styled ones need: the head of their file, with its styles. */
  head: string;
  /** When its lines start, in seconds and in order, and when they end, where the index says so. */
  starts: number[];
  ends: (number | undefined)[];
  /** The line after the last one that comes along with this one: they lie close together. */
  along(line: number): number;
  /** Fetches some lines, by their number, `to` not included. */
  lines(from: number, to: number): Promise<Line[]>;
  /** Whether the index has all of them, as far as the file says how many there are. */
  complete(): Promise<boolean>;
}

export interface FilmSubtitles {
  /**
   * The subtitles that are the file's stream number `index`, which is how the server counts them. Undefined when they
   * can't be had from the file line by line, or what's there isn't what the server says it is (`codec`).
   */
  track(index: number, codec: string): SubtitleTrack | undefined;
}

export async function subtitlesIn(read: Read): Promise<FilmSubtitles | undefined> {
  const file = new Pieces(read);
  const kind = await kindOf(file);
  if (kind === 'matroska') {
    const film = await matroska(file);
    if (!film) return undefined;
    // The ones ffmpeg counts, which finds the streams for the server: pictures, sound, subtitles and data.
    const streams = [...elements(film.tracks, whole(film.tracks))].filter((t) => t.id === 0xae && [1, 2, 17, 33].includes(value(film.tracks, t, 0x83)));
    return { track: (index, codec) => streams[index] && fromMatroska(read, film, streams[index]!, codec.toLowerCase()) };
  }
  if (kind === 'mp4') {
    const b = await movie(file);
    if (!b) return undefined;
    const streams = [...boxes(b, whole(b))].filter((x) => x.type === 'trak');
    return { track: (index, codec) => (streams[index] && codec.toLowerCase() === 'mov_text' ? fromMp4(read, b, streams[index]!) : undefined) };
  }
  return undefined;
}

/** Lines are fetched together when no more than this is between them, and no more than that in all. */
const GAP = 32 * 1024;
const MOST = 256 * 1024;

function together(places: number[], sizeOf: (n: number) => number) {
  return (line: number) => {
    let to = line + 1;
    while (to < places.length && places[to]! >= places[to - 1]! && places[to]! - places[to - 1]! - sizeOf(to - 1) <= GAP && places[to]! + sizeOf(to) - places[line]! <= MOST) to++;
    return to;
  };
}

const utf8 = (b: Uint8Array) => new TextDecoder().decode(b).replace(/\0+$/, '');

// ---------------------------------------------------------------- Matroska and WebM

/** What Matroska calls them, and what the server does. */
const KINDS: Record<string, [kind: SubtitleTrack['kind'], names: string[]]> = {
  'S_TEXT/UTF8': ['words', ['subrip', 'srt']],
  'S_TEXT/ASCII': ['words', ['subrip', 'srt']],
  'S_TEXT/WEBVTT': ['words', ['webvtt', 'vtt']],
  'S_TEXT/ASS': ['ass', ['ass', 'ssa']],
  'S_TEXT/SSA': ['ass', ['ass', 'ssa']],
  S_ASS: ['ass', ['ass', 'ssa']],
  S_SSA: ['ass', ['ass', 'ssa']],
};

/** A cluster's own head is as short as this, and up to so much longer. The index counts from behind it. */
const HEAD = 5;
const HEADS = 7;
/** What a line takes at most. */
const LONGEST = 16 * 1024 * 1024;
/** What can come after a block: how the ids of the others begin that a cluster has, and of what follows one. */
const AFTER = [BLOCK, GROUP, 0xa7, 0xab, 0xaf, 0xbf, 0xe7, 0xec, 0x10, 0x11, 0x12, 0x15, 0x16, 0x19, 0x1c, 0x1f];
/** How long a line without an end is shown. Text always has one. */
const UNENDED = 5;

function fromMatroska(read: Read, film: Matroska, track: Element, codec: string): SubtitleTrack | undefined {
  const { base, tick, tracks } = film;
  const [kind, names] = KINDS[codecOf(tracks, track)] ?? [];
  const unpack = unpacking(tracks, first(tracks, track, 0x6d80));
  if (!kind || !names!.includes(codec) || !unpack) return undefined;
  const ours = value(tracks, track, 0xd7);
  const index = placesOf(film, ours);
  // Without its place in the cluster a line would have to be looked for among the pictures.
  if (!index.length || index.some((p) => p.inside == null)) return undefined;
  const about = first(tracks, track, 0x63a2);

  const places = index.map((p) => base + p.cluster + HEAD + p.inside!);
  /** How much to fetch for one: the ones before it say how long they are. */
  let length = 512;
  /** How long the clusters' heads are, going by the last one. */
  let head = 0;

  /** The block at a place, or how much more of the file it takes to tell. */
  const blockAt = (b: Uint8Array, at: number) => {
    for (const more of [head, ...Array.from({ length: HEADS + 1 }, (_, i) => i)]) {
      const e = element(b, at + more);
      if (!e || (e.id !== BLOCK && e.id !== GROUP) || e.to - e.from > LONGEST) continue;
      const block = e.id === BLOCK ? e : first(b, { from: e.from, to: Math.min(e.to, b.length) }, GROUPED);
      const [of, from] = (block && number(b, block.from)) || [];
      // Its flags too: some have no meaning, and a line shares its block with no other.
      if (of !== ours || from! + 3 > b.length || b[from! + 2]! & 0x76) continue;
      if (e.to > b.length) return { short: e.to - b.length };
      // It could be chance that it looks like one: what's in a group fills it, and something known comes after a block.
      const parts = e.id === GROUP ? [...elements(b, e)] : [];
      if (e.id === GROUP ? parts.at(-1)!.to !== e.to : e.to < b.length && !AFTER.includes(b[e.to]!)) continue;
      head = more;
      const lasts = parts.find((x) => x.id === 0x9b);
      return { data: b.slice(from! + 3, block!.to), lasts: lasts && unsigned(b, lasts), size: e.to - at };
    }
    return undefined;
  };

  return {
    kind,
    head: kind === 'ass' ? assHead(about ? utf8(tracks.subarray(about.from, about.to)) : '') : '',
    starts: index.map((p) => p.time * tick),
    ends: index.map((p) => (p.lasts == null ? undefined : (p.time + p.lasts) * tick)),
    along: together(places, () => length),
    async lines(from, to) {
      const at = places[from]!;
      let b = await read(at, places[to - 1]! + length);
      const found: Line[] = [];
      for (let n = from; n < to; n++) {
        let block = blockAt(b, places[n]! - at);
        if (block?.short) {
          const rest = await read(at + b.length, at + b.length + block.short);
          b = join(b, rest);
          block = blockAt(b, places[n]! - at);
        }
        if (!block?.data) continue;
        length = Math.round(Math.min(64 * 1024, Math.max(length * 0.95, 256, block.size * 1.2)));
        const { time, lasts = block.lasts } = index[n]!;
        found.push({ start: time * tick, end: lasts == null ? time * tick + UNENDED : (time + lasts) * tick, said: utf8(await unpack(block.data)) });
      }
      return found;
    },
    async complete() {
      const tags = await film.tags();
      const said = tags && tagOf(tags, value(tracks, track, 0x73c5), 'NUMBER_OF_FRAMES');
      return !said || Number(said) === index.length;
    },
  };
}

const FIELDS = 'Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text';

/** The head of an ASS file, down to what its lines are made of. */
function assHead(head: string) {
  const old = /^\[v4 styles\]/im.test(head);
  const format = `Format: ${old ? 'Marked' : 'Layer'}, ${FIELDS}`;
  const events = head.search(/^\[events\]/im);
  if (events < 0) return `${head.trimEnd()}\n\n[Events]\n${format}\n`;
  return /^format:/im.test(head.slice(events)) ? `${head.trimEnd()}\n` : `${head.trimEnd()}\n${format}\n`;
}

/** Styled lines as a file of their own has them, below its head. */
export function assFile(head: string, lines: Line[]) {
  const time = (t: number) => {
    const c = Math.max(0, Math.round(t * 100));
    return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, '0')}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`;
  };
  return head + lines.map((l) => l.said.replace(/^[^,]*,([^,]*),/, (_, layer) => `Dialogue: ${layer},${time(l.start)},${time(l.end)},`)).join('\n');
}

// ---------------------------------------------------------------- MP4 and MOV

function fromMp4(read: Read, b: Uint8Array, track: Box): SubtitleTrack | undefined {
  const names = box(b, track, 'mdia', 'minf', 'stbl', 'stsd');
  if (!names || !['tx3g', 'text'].includes(boxAt(b, names.from + 8).type)) return undefined;
  const all = samplesOf(b, track);
  // Between its lines are ones that say nothing.
  const said = all?.sizes.flatMap((size, n) => (size > 2 ? [n] : []));
  if (!all || !said?.length) return undefined;
  const [places, sizes, starts, ends] = [all.places, all.sizes, all.starts, all.ends].map((list) => said.map((n) => list[n]!)) as [number[], number[], number[], number[]];
  return {
    kind: 'words',
    head: '',
    starts,
    ends,
    along: together(places, (n) => sizes[n]!),
    async lines(from, to) {
      const at = places[from]!;
      const piece = await read(at, places[to - 1]! + sizes[to - 1]!);
      return starts.slice(from, to).flatMap((start, i) => {
        const n = from + i;
        const sample = piece.subarray(places[n]! - at, places[n]! - at + sizes[n]!);
        return sample.length < sizes[n]! ? [] : [{ start, end: ends[n]!, said: timedText(sample) }];
      });
    },
    complete: async () => true,
  };
}

/** Text as an MP4 keeps it: how long it is, the letters, and which of them are bold, italic or underlined. As tags here. */
function timedText(b: Uint8Array) {
  const n = u16(b, 0);
  const bytes = b.subarray(2, 2 + n);
  const wide = n > 1 && [0xfeff, 0xfffe].includes(u16(bytes, 0));
  const letters = [...new TextDecoder(wide ? (bytes[0] === 0xfe ? 'utf-16be' : 'utf-16le') : 'utf-8').decode(bytes)];
  const out = letters.map((c) => (c === '<' ? '&lt;' : c === '&' ? '&amp;' : c));
  const styles = box(b, { from: 2 + n, to: b.length }, 'styl');
  for (let i = 0; styles && i < u16(b, styles.from); i++) {
    const at = styles.from + 2 + 12 * i;
    const [from, to, face] = [u16(b, at), Math.min(u16(b, at + 2), out.length), b[at + 6]!];
    if (from < to) for (const [bit, tag] of [[1, 'b'], [2, 'i'], [4, 'u']] as const) if (face & bit) (out[from] = `<${tag}>${out[from]}`), (out[to - 1] += `</${tag}>`);
  }
  return out.join('');
}

// ---------------------------------------------------------------- at hand

/** So many seconds of them are kept at hand, and fetched again once there are fewer than that left. */
const AHEAD = 5 * 60;
const ENOUGH = 3 * 60;
/** Those of the next so many seconds come a few at once. For the rest one at a time will do: the video needs the server too. */
const SOON = 60;
const LANES = 3;
/** Without an end in the index a line may have started this long ago and still be on. */
const BEFORE = 30;
/** A piece that didn't come is asked for again after this, and then after twice as long, up to a limit. */
const AGAIN_MS = 1_000;
const AGAIN_AT_MOST_MS = 16_000;
/** After so many failures in a row, with nothing had before, it's better to ask the server for them. */
const FAILURES = 3;

/** Keeps the lines of a track at hand for where the video is: what's on now, and the next minutes. */
export class LinesNear {
  private now = 0;
  /** Which of the lines are here, or on their way. */
  private asked: Uint8Array;
  private lanes = 0;
  /** It's stocking up, not living off what's here. */
  private filling = true;
  private had = 0;
  private lacking = 0;
  private failures = 0;
  private again?: ReturnType<typeof setTimeout>;
  over = false;

  /** `gone`: they can't be had this way after all. */
  constructor(
    private track: SubtitleTrack,
    private got: (lines: Line[]) => void,
    private gone: () => void,
  ) {
    this.asked = new Uint8Array(track.starts.length);
  }

  /** Where the video is now, in seconds. */
  at(now: number) {
    this.now = now;
    while (!this.over && !this.again) {
      const from = this.next(this.filling ? AHEAD : ENOUGH);
      this.filling = from >= 0 || this.lanes > 0;
      if (from < 0 || this.lanes >= (this.track.starts[from]! < now + SOON ? LANES : 1)) return;
      const to = this.track.along(from);
      let end = from + 1;
      while (end < to && !this.asked[end]) end++;
      void this.fetch(from, end);
    }
  }

  /** There's nothing to wait for: all that's said in the next minutes is here. */
  get idle() {
    return !this.lanes && !this.again;
  }

  close() {
    this.over = true;
    clearTimeout(this.again);
  }

  /** The first line nobody has asked for yet, of those on now or in the next so many seconds. */
  private next(ahead: number) {
    const { starts, ends } = this.track;
    for (let n = 0; n < starts.length && starts[n]! < this.now + ahead; n++) if (!this.asked[n] && (ends[n] ?? starts[n]! + BEFORE) > this.now) return n;
    return -1;
  }

  private async fetch(from: number, to: number) {
    this.lanes++;
    this.asked.fill(1, from, to);
    try {
      const lines = await this.track.lines(from, to);
      if (this.over) return;
      this.failures = 0;
      this.had += lines.length;
      this.lacking += to - from - lines.length;
      // The index is of another file, or doesn't mean what it does elsewhere.
      if (this.lacking > 2 && this.lacking > this.had / 10) return this.giveUp();
      if (lines.length) this.got(lines);
    } catch (e) {
      if (this.over) return;
      this.asked.fill(0, from, to);
      this.failures++;
      if (e instanceof NoParts || (!this.had && this.failures >= FAILURES)) return this.giveUp();
      this.again ??= setTimeout(() => ((this.again = undefined), this.at(this.now)), Math.min(AGAIN_AT_MOST_MS, AGAIN_MS * 2 ** (this.failures - 1)));
    } finally {
      this.lanes--;
      if (!this.over) this.at(this.now);
    }
  }

  private giveUp() {
    this.close();
    this.gone();
  }
}
