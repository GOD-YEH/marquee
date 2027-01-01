// The index in a video's file (Matroska and WebM, MP4 and MOV), read a piece at a time: what's in the file, and where,
// without reading the video. keyframes.ts takes the pictures over the timeline out of it, filmsubs.ts the subtitles.

/** Gives a piece of the file, `to` not included. It's shorter where the file ends. */
export interface Read {
  (from: number, to: number): Promise<Uint8Array>;
  /** The same piece as it comes, for whoever can begin with some of it. */
  flowing?: (from: number, to: number) => AsyncIterable<Uint8Array>;
}

/** An index is a few megabytes at most, a long film's too. */
const MOST = 64 * 1024 * 1024;

/** What kind of file it is, by its first bytes. */
export async function kindOf(file: Pieces): Promise<'matroska' | 'mp4' | undefined> {
  const b = await file.from(0, 12);
  if (b.length < 12) return undefined;
  if (u32(b, 0) === EBML) return 'matroska';
  return ['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide'].includes(text(b, 4)) ? 'mp4' : undefined;
}

/** The file, a piece at a time. The last one is kept, because an index is looked at a few bytes here and there. */
export class Pieces {
  private at = 0;
  private piece: Uint8Array = new Uint8Array();
  constructor(private read: Read) {}

  /** `n` bytes from a place on, or what the file still has. If they have to be fetched, `ahead` more come along. */
  async from(at: number, n: number, ahead = 64 * 1024): Promise<Uint8Array> {
    const end = this.at + this.piece.length;
    let have = at >= this.at && at <= end ? this.piece.subarray(at - this.at) : new Uint8Array();
    if (have.length < n) {
      const more = await this.read(at + have.length, at + Math.max(n, have.length + ahead));
      have = have.length ? join(have, more) : more;
      this.at = at;
      this.piece = have;
    }
    return have;
  }
}

export function join(a: Uint8Array, b: Uint8Array) {
  const both = new Uint8Array(a.length + b.length);
  both.set(a);
  both.set(b, a.length);
  return both;
}

export const u16 = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!;
export const u32 = (b: Uint8Array, at: number) => u16(b, at) * 65536 + u16(b, at + 2);
export const i32 = (b: Uint8Array, at: number) => u32(b, at) | 0;
export const u64 = (b: Uint8Array, at: number) => u32(b, at) * 2 ** 32 + u32(b, at + 4);
export const text = (b: Uint8Array, at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n));

/** A part of the file: where what's in it begins and ends, in the piece it was read from. */
export interface Part {
  from: number;
  to: number;
}

export function pick<T>(all: Iterable<T>, is: (x: T) => boolean) {
  for (const x of all) if (is(x)) return x;
  return undefined;
}

// ---------------------------------------------------------------- Matroska and WebM

const EBML = 0x1a45dfa3;
const SEGMENT = 0x18538067;
const CONTENTS = 0x114d9b74;
const INFO = 0x1549a966;
const TRACKS = 0x1654ae6b;
const CUES = 0x1c53bb6b;
const TAGS = 0x1254c367;
const ATTACHED = 0x1941a469;
export const CLUSTER = 0x1f43b675;
export const BLOCK = 0xa3;
export const GROUP = 0xa0;
/** The block in a group. */
export const GROUPED = 0xa1;

export interface Element extends Part {
  id: number;
}

/** The element at a place, if its head is all there. One whose length nobody knew when it was written never ends. */
export function element(b: Uint8Array, at: number): Element | undefined {
  const [id, from] = number(b, at, false) ?? [];
  const [size, begin] = (from && number(b, from)) || [];
  return id != null && begin ? { id, from: begin, to: begin + size! } : undefined;
}

/** A number whose first bits say how many bytes it has, and where it ends. In an id those bits belong to it. */
export function number(b: Uint8Array, at: number, bare = true): [n: number, end: number] | undefined {
  const bytes = Math.clz32(b[at] ?? 0) - 23;
  if (bytes > 8 || at + bytes > b.length) return undefined;
  let n = bare ? b[at]! & (255 >> bytes) : b[at]!;
  for (let i = 1; i < bytes; i++) n = n * 256 + b[at + i]!;
  return [bare && n === 2 ** (7 * bytes) - 1 ? Infinity : n, at + bytes];
}

export function* elements(b: Uint8Array, { from, to }: Part): Generator<Element> {
  for (let e: Element | undefined; from < to && (e = element(b, from)); from = e.to) yield e;
}
export const first = (b: Uint8Array, within: Part, id: number) => pick(elements(b, within), (e) => e.id === id);
/** The number in an element, or what it is when it isn't there. */
export function value(b: Uint8Array, within: Part, id: number, otherwise = 0) {
  const e = first(b, within, id);
  return e ? unsigned(b, e) : otherwise;
}
export function unsigned(b: Uint8Array, { from, to }: Part) {
  let n = 0;
  for (; from < to; from++) n = n * 256 + b[from]!;
  return n;
}

export interface Matroska {
  /** What its places are counted from. */
  base: number;
  /** How long one of its ticks is, in seconds. */
  tick: number;
  tracks: Uint8Array;
  cues: Uint8Array;
  /** What it says about its tracks, their number of blocks among other things. Fetched when asked for. */
  tags(): Promise<Uint8Array | undefined>;
}
export const whole = (b: Uint8Array): Part => ({ from: 0, to: b.length });

/** The index is mostly at the end, and larger than what's read at a time before that. */
const INDEX_AHEAD = 256 * 1024;

/** Its tracks and its index. A file without one has nothing for us: finding a moment in it means reading all before it. */
export async function matroska(file: Pieces): Promise<Matroska | undefined> {
  const start = await file.from(0, 64);
  const segment = element(start, element(start, 0)!.to);
  if (segment?.id !== SEGMENT) return undefined;
  const base = segment.from;

  // What comes before the film, and what the list of contents says comes after it: the index, mostly.
  const parts = new Map<number, Uint8Array>();
  const elsewhere = new Map<number, number>();
  const take = async (at: number, ahead?: number, wanted = [CONTENTS, INFO, TRACKS, CUES]) => {
    const e = element(await file.from(at, 12, ahead), 0);
    if (e && e.id !== CONTENTS) elsewhere.set(e.id, at - base);
    if (!e || !wanted.includes(e.id) || e.to > MOST) return e;
    const b = await file.from(at, e.to);
    if (b.length < e.to) return undefined;
    if (e.id !== CONTENTS) parts.set(e.id, b.slice(e.from, e.to));
    else
      for (const seek of elements(b, e)) {
        const [id, where] = [value(b, seek, 0x53ab), value(b, seek, 0x53ac)];
        const known = !id || elsewhere.has(id);
        if (!known) elsewhere.set(id, where);
        if (!known && id === CONTENTS) await take(base + where);
      }
    return e;
  };
  for (let at = base; parts.size < 3; ) {
    const e = await take(at);
    if (!e || e.id === CLUSTER || e.to === Infinity) break;
    at += e.to;
  }
  for (const id of [INFO, TRACKS, CUES]) if (!parts.has(id) && elsewhere.has(id)) await take(base + elsewhere.get(id)!, INDEX_AHEAD);
  const [info, tracks, cues] = [INFO, TRACKS, CUES].map((id) => parts.get(id));
  const tags = async () => {
    if (elsewhere.has(TAGS)) await take(base + elsewhere.get(TAGS)!, undefined, [TAGS]);
    return parts.get(TAGS);
  };
  return tracks && cues && { base, tick: (info ? value(info, whole(info), 0x2ad7b1, 1e6) : 1e6) / 1e9, tracks, cues, tags };
}

export type Index = { kind: 'matroska'; film: Matroska } | { kind: 'mp4'; moov: Uint8Array; parted?: Parted[] };

/** The index of a file. Undefined when it has none, or is of another kind. */
export async function indexOf(read: Read): Promise<Index | undefined> {
  const file = new Pieces(read);
  const kind = await kindOf(file);
  if (kind === 'matroska') {
    const film = await matroska(file);
    return film && { kind, film };
  }
  const found = kind && (await movie(file));
  return found && { kind: 'mp4', ...found };
}

/** The most that the head of an element takes. */
const HEAD = 12;

/**
 * What's attached to a film (fonts for its subtitles, mostly) and comes before the video: where that is, its head included.
 * `start` is as much of the file's beginning as there is. When that's too little to say, the place from which on it is.
 */
export function attachedIn(start: Uint8Array): Part | number | undefined {
  for (let at = 0; ; ) {
    const e = element(start, at);
    if (!e) return start.length < at + HEAD ? at : undefined;
    if (e.id === ATTACHED) return { from: at, to: e.to };
    if (at === 0 ? e.id !== EBML : e.id === CLUSTER) return undefined;
    at = e.id === SEGMENT ? e.from : e.to;
  }
}

/** The head of an element that says it's empty, for one that takes so much in all. */
export function emptied(length: number): Uint8Array {
  const n = length - 9;
  return Uint8Array.of(0xec, 1, ...[6, 5, 4, 3, 2, 1, 0].map((i) => Math.floor(n / 256 ** i) % 256));
}

const named = (b: Uint8Array, e?: Part) => (e ? text(b, e.from, e.to - e.from).replace(/\0+$/, '') : '');

/** A track's name for how it's stored, "V_AV1" say. */
export const codecOf = (tracks: Uint8Array, track: Part) => named(tracks, first(tracks, track, 0x86));

/** What the tags say of a track, by the number it's known by there (its UID). */
export function tagOf(tags: Uint8Array, track: number, name: string): string | undefined {
  for (const tag of elements(tags, whole(tags))) {
    const about = first(tags, tag, 0x63c0);
    if (!about || value(tags, about, 0x63c5) !== track) continue;
    for (const x of elements(tags, tag)) if (x.id === 0x67c8 && named(tags, first(tags, x, 0x45a3)) === name) return named(tags, first(tags, x, 0x4487));
  }
  return undefined;
}

/** A place in the index: when, in ticks, in which cluster and, where the file says so, how far into it and for how long. */
export interface Place {
  time: number;
  cluster: number;
  inside?: number;
  lasts?: number;
}

/** What the index has of a track, in order. */
export function placesOf({ cues }: Matroska, track: number): Place[] {
  const places: Place[] = [];
  const maybe = (at: Part, id: number) => {
    const e = first(cues, at, id);
    return e && unsigned(cues, e);
  };
  for (const cue of elements(cues, whole(cues)))
    for (const at of elements(cues, cue))
      if (at.id === 0xb7 && value(cues, at, 0xf7) === track)
        places.push({ time: value(cues, cue, 0xb3), cluster: value(cues, at, 0xf1), inside: maybe(at, 0xf0), lasts: maybe(at, 0xb2) });
  return places.sort((a, b) => a.time - b.time || a.cluster - b.cluster || (a.inside ?? 0) - (b.inside ?? 0));
}

type Unpack = (x: Uint8Array) => Uint8Array | Promise<Uint8Array>;
/** How to get what's in a block, when it was made smaller to be stored: by zlib, or by leaving out bytes they all begin with. */
export function unpacking(b: Uint8Array, encodings?: Part): Unpack | undefined {
  const how = encodings && first(b, encodings, 0x6240);
  if (!how) return (x: Uint8Array) => x;
  const packed = first(b, how, 0x5034);
  if (!packed || value(b, how, 0x5033)) return undefined; // it's locked
  const kind = value(b, packed, 0x4254);
  const same = first(b, packed, 0x4255);
  const start = same ? b.slice(same.from, same.to) : new Uint8Array();
  if (kind === 3) return (x: Uint8Array) => join(start, x);
  if (kind === 0) return async (x: Uint8Array) => new Uint8Array(await new Response(new Blob([x as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  return undefined;
}

// ---------------------------------------------------------------- MP4 and MOV

export interface Box extends Part {
  type: string;
}

export function boxAt(b: Uint8Array, at: number): Box {
  const size = u32(b, at);
  return { type: text(b, at + 4), from: at + (size === 1 ? 16 : 8), to: at + (size === 1 ? u64(b, at + 8) : size || Infinity) };
}
export function* boxes(b: Uint8Array, { from, to }: Part): Generator<Box> {
  for (let x: Box; from + 8 <= to && (x = boxAt(b, from)).to > from; from = x.to) yield x;
}
/** A box in a box in a box, by their names. */
export const box = (b: Uint8Array, within: Part | undefined, ...types: string[]) => types.reduce<Part | undefined>((p, type) => p && pick(boxes(b, p), (x) => x.type === type), within);

/** A part of a film that was put together from parts, as its index has it: of which track, where it lies and when it shows, in seconds. */
export interface Parted {
  track: number;
  at: number;
  start: number;
}

/** Its index: everything about its tracks and, in a film made of parts (a smaller download, electron/pieces.ts), where those are. */
async function movie(file: Pieces): Promise<{ moov: Uint8Array; parted?: Parted[] } | undefined> {
  for (let at = 0; ; ) {
    const b = await file.from(at, 16);
    if (b.length < 16) return undefined;
    const x = boxAt(b, 0);
    if (x.type === 'moov' && x.to < MOST) {
      const moov = (await file.from(at, x.to)).subarray(x.from, x.to);
      return box(moov, whole(moov), 'mvex') ? { moov, parted: await partsAfter(file, at + x.to) } : { moov };
    }
    if (x.to === Infinity || x.to < 8) return undefined;
    at += x.to;
  }
}

/** The lists of parts (sidx), which lie right behind everything about the tracks. Only of parts that begin with a whole picture. */
async function partsAfter(file: Pieces, from: number): Promise<Parted[]> {
  const all: Parted[] = [];
  for (let at = from; ; ) {
    const head = await file.from(at, 16);
    const x = head.length < 16 ? undefined : boxAt(head, 0);
    if (!x || (x.type !== 'sidx' && x.type !== 'free') || x.to < 8 || x.to > MOST) return all;
    if (x.type === 'sidx') {
      const b = await file.from(at, x.to);
      if (b.length < x.to) return all;
      const long = b[x.from] ? 8 : 4;
      const [track, second] = [u32(b, x.from + 4), u32(b, x.from + 8)];
      const [begin, gap] = [0, long].map((n) => (long === 8 ? u64 : u32)(b, x.from + 12 + n)) as [number, number];
      let [line, place, time] = [x.from + 16 + 2 * long, at + x.to + gap, begin];
      for (let n = u16(b, line - 2); n && line + 12 <= x.to; n--, line += 12) {
        // One that's another list isn't followed.
        if (b[line]! < 128 && b[line + 8]! >= 128) all.push({ track, at: place, start: time / second });
        place += u32(b, line) % 2 ** 31;
        time += u32(b, line + 4);
      }
    }
    at += x.to;
  }
}

/** The first frame of a track in the part of a film that begins here. */
export async function firstIn(file: Pieces, at: number, track: number, usual = 0): Promise<Uint8Array | undefined> {
  const x = boxAt(await file.from(at, 16, 256 * 1024), 0);
  if (x.type !== 'moof' || x.to > MOST) return undefined;
  const b = await file.from(at, x.to);
  for (const t of boxes(b, x)) {
    const [about, run] = ['tfhd', 'trun'].map((type) => t.type === 'traf' && box(b, t, type)) as (Part | undefined)[];
    if (!about || !run || u32(b, about.from + 4) !== track) continue;
    // Each says in its flags what it has: only that is there, one after the other.
    const [has, holds] = [u32(b, about.from), u32(b, run.from)];
    let p = about.from + 8;
    const base = has & 1 ? u64(b, p) : at;
    p += (has & 1 ? 8 : 0) + (has & 2 ? 4 : 0) + (has & 8 ? 4 : 0);
    if (has & 16) usual = u32(b, p);
    p = run.from + 8;
    const place = base + (holds & 1 ? i32(b, p) : x.to + 8);
    p += (holds & 1 ? 4 : 0) + (holds & 4 ? 4 : 0) + (holds & 0x100 ? 4 : 0);
    const size = holds & 0x200 ? u32(b, p) : usual;
    const data = size ? await file.from(place, size, 0) : b;
    return !size || data.length < size ? undefined : data.slice(0, size);
  }
  return undefined;
}

/** What a track is made of, frames or lines: where each is in the file, how large, and from when to when it shows, in seconds. */
export interface Samples {
  places: number[];
  sizes: number[];
  starts: number[];
  ends: number[];
}

/** `alone`: only the ones that need no other to be decoded. Without a list of them that's every one. */
export function samplesOf(b: Uint8Array, track: Part, alone = false): Samples | undefined {
  const media = box(b, track, 'mdia');
  const head = box(b, media, 'mdhd');
  const table = box(b, media, 'minf', 'stbl');
  const [lengths, shifts, keys, sizes, chunks, places, long] = ['stts', 'ctts', 'stss', 'stsz', 'stsc', 'stco', 'co64'].map((type) => box(b, table, type));
  if (!head || !sizes || !chunks || !(places || long) || !lengths) return undefined;

  // Which, by their number from 0.
  const same = u32(b, sizes.from + 4);
  const count = u32(b, sizes.from + 8);
  const wanted = alone && keys ? Array.from({ length: u32(b, keys.from + 4) }, (_, i) => u32(b, keys.from + 8 + 4 * i) - 1) : Array.from({ length: count }, (_, i) => i);
  const sizeOf = (n: number) => same || u32(b, sizes.from + 12 + 4 * n);

  // Where they are: they lie in chunks, and runs of chunks hold as many.
  const at: number[] = [];
  const all = u32(b, (places ?? long)!.from + 4);
  const runs = u32(b, chunks.from + 4);
  for (let chunk = 0, run = 0, frame = 0; chunk < all && at.length < wanted.length; chunk++) {
    while (run + 1 < runs && u32(b, chunks.from + 8 + 12 * (run + 1)) <= chunk + 1) run++;
    const end = Math.min(count, frame + u32(b, chunks.from + 12 + 12 * run));
    let place = places ? u32(b, places.from + 8 + 4 * chunk) : u64(b, long!.from + 8 + 8 * chunk);
    if (wanted[at.length]! < end) for (let n = frame; n < end; place += sizeOf(n++)) if (n === wanted[at.length]) at.push(place);
    frame = end;
  }

  // And when. Both lists say for how many in a row something holds.
  const each = (list: Part, tell: (key: number, into: number, what: number) => void, done: (many: number, what: number) => void = () => undefined) => {
    for (let i = 0, k = 0, n = 0; i < u32(b, list.from + 4); i++) {
      const [many, what] = [u32(b, list.from + 8 + 8 * i), i32(b, list.from + 12 + 8 * i)];
      for (; k < at.length && wanted[k]! < n + many; k++) tell(k, wanted[k]! - n, what);
      n += many;
      done(many, what);
    }
  };
  const starts: number[] = [];
  const last: number[] = [];
  let clock = 0;
  each(lengths, (k, into, length) => ((starts[k] = clock + into * length), (last[k] = length)), (many, length) => (clock += many * length));
  if (shifts) each(shifts, (k, _into, by) => (starts[k]! += by));
  // Where the film begins in all that, or -1 for a gap before it.
  const edits = box(b, track, 'edts', 'elst');
  const begin = edits && u32(b, edits.from + 4) ? Math.max(0, b[edits.from] ? i32(b, edits.from + 16) * 2 ** 32 + u32(b, edits.from + 20) : i32(b, edits.from + 12)) : 0;
  const second = u32(b, head.from + (b[head.from] ? 20 : 12));
  const known = Math.min(at.length, starts.length);
  if (!known || !second) return undefined;
  return {
    places: at.slice(0, known),
    sizes: wanted.slice(0, known).map(sizeOf),
    starts: starts.slice(0, known).map((t) => (t - begin) / second),
    ends: starts.slice(0, known).map((t, k) => (t + last[k]! - begin) / second),
  };
}
