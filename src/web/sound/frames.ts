// A film's picture and one of its sound tracks, read out of the file from any moment on, in the order they lie there.
// Matroska and MP4 with an index; what's here for other files is nothing, and the server converts their sound.
import {
  BLOCK, box, boxAt, boxes, CLUSTER, codecOf, element, elements, first, GROUP, GROUPED, i32, number, placesOf, samplesOf, text, u16, unpacking, value, whole,
  type Index, type Matroska, type Part, type Read,
} from '../../film';
import { configOf, lastBefore, lateOf, MATROSKA, MP4 } from '../../keyframes';

/** What sound.c calls them. */
export const CODECS = ['ac3', 'eac3', 'dts', 'truehd'];

export interface Picture {
  /** How a browser is told of it, "hvc1.2.4.L153.B0" say. */
  codec: string;
  width: number;
  height: number;
  /** The boxes that describe it in an MP4: the decoder's setup, its colors, the shape of its pixels. */
  boxes: Uint8Array[];
  /** The most frames that are decoded before one that's shown earlier. */
  late: number;
}

/** A frame, or a piece of sound. */
export interface Piece {
  sound: boolean;
  /** When it's shown or heard, in seconds. Not there for one that follows the last. */
  time?: number;
  /** It needs no other to be decoded. */
  key: boolean;
  data: Uint8Array;
}

export interface Pieces {
  /** When the picture it begins with is shown. */
  start: number;
  /** The next few. Undefined at the end. */
  next(): Promise<Piece[] | undefined>;
}

export interface Frames {
  picture: Picture;
  /** Its number in CODECS. */
  codec: number;
  channels: number;
  /** From the last key frame up to a moment. */
  from(at: number, read: Read): Pieces;
}

/** `sound`: which of the file's sound tracks, from 0. `codec`: what the server says it is. */
export function framesOf(index: Index | undefined, sound: number, codec: string): Frames | undefined {
  const found = index?.kind === 'matroska' ? inMatroska(index.film, sound) : index && inMp4(index.moov, sound);
  return found?.codec === CODECS.indexOf(codec) ? found : undefined;
}

// ---------------------------------------------------------------- the file, from a place on

const FIRST = 256 * 1024;
const MOST = 4 * 1024 * 1024;

function joined(all: Uint8Array[]) {
  const b = new Uint8Array(all.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of all) b.set(x, at), (at += x.length);
  return b;
}
async function* atOnce(piece: Promise<Uint8Array>) {
  yield await piece;
}

/** Reads on and on, and has what comes as soon as it's there. Each piece that's asked for is larger than the last, up to 4 MB. */
class Along {
  private have = new Uint8Array();
  /** Where in the file what's here ends. */
  private end: number;
  /** The piece that's on its way, how much of it is still to come, and the next bit of it. */
  private piece?: AsyncIterator<Uint8Array>;
  private left = 0;
  private coming?: Promise<IteratorResult<Uint8Array>>;
  private size = FIRST;
  private over = false;

  constructor(
    private read: Read,
    /** Where in the file it is. */
    public at: number,
  ) {
    this.end = at;
  }

  /** What's here from this place on. */
  get rest() {
    return this.have.subarray(Math.max(0, this.have.length - (this.end - this.at)));
  }

  /** Waits until so much is here. False when the file ends before that. */
  async fill(n: number): Promise<boolean> {
    if (this.has(n)) return true;
    const came = [this.rest];
    try {
      while (!this.has(n) && !this.over) {
        const { done, value } = await (this.coming ?? this.ask());
        if (done) {
          // Less than was asked for: the file ends here.
          this.over = this.left > 0;
          this.piece = this.coming = undefined;
          if (!this.over) void this.ask();
          continue;
        }
        this.left -= value.length;
        this.end += value.length;
        came.push(value as Uint8Array<ArrayBuffer>);
        void this.ask();
      }
    } finally {
      if (came.length > 1) this.have = joined(came);
    }
    return this.has(n);
  }

  /** Whether so much is here. */
  has(n: number) {
    return this.end - this.at >= n;
  }

  /** Has the next bit on its way. */
  private ask() {
    if (!this.piece) {
      const [from, to] = [this.end, this.end + this.size];
      this.left = this.size;
      this.size = Math.min(MOST, this.size * 2);
      this.piece = (this.read.flowing?.(from, to) ?? atOnce(this.read(from, to)))[Symbol.asyncIterator]();
    }
    this.coming = this.piece.next();
    // It's waited for later, and may have failed by then.
    this.coming.catch(() => undefined);
    return this.coming;
  }

  /** Moves on, over what isn't wanted, or to another place. */
  skip(n: number) {
    this.at += n;
    if (n >= 0 && this.at - this.end < MOST) return;
    void this.piece?.return?.().catch(() => undefined);
    this.have = new Uint8Array();
    this.end = this.at;
    this.piece = this.coming = undefined;
    this.over = false;
    this.size = FIRST;
  }

  async take(n: number): Promise<Uint8Array | undefined> {
    if (!(await this.fill(n))) return undefined;
    const b = this.rest.subarray(0, n);
    this.at += n;
    return b;
  }
}

// ---------------------------------------------------------------- Matroska

const TRACK = 0xae;
const KINDS: [name: string, codec: number][] = [['A_AC3', 0], ['A_EAC3', 1], ['A_DTS', 2], ['A_TRUEHD', 3]];

function inMatroska(film: Matroska, sound: number): Frames | undefined {
  const { base, tick, tracks: b } = film;
  const all = [...elements(b, whole(b))].filter((t) => t.id === TRACK);
  const video = all.find((t) => value(b, t, 0x83) === 1);
  const audio = all.filter((t) => value(b, t, 0x83) === 2)[sound];
  if (!video || !audio) return undefined;

  const kind = MATROSKA[codecOf(b, video)] ?? '';
  const about = first(b, video, 0x63a2);
  const setup = about && b.slice(about.from, about.to);
  const config = setup && SETUPS[kind] && configOf(kind, setup);
  const seen = first(b, video, 0xe0);
  const name = codecOf(b, audio);
  const codec = KINDS.find(([k]) => name === k || name.startsWith(`${k}/`))?.[1];
  const [unpackPicture, unpackSound] = [video, audio].map((t) => unpacking(b, first(b, t, 0x6d80)));
  const places = placesOf(film, value(b, video, 0xd7));
  if (!config || !seen || codec == null || !unpackPicture || !unpackSound || !places.length) return undefined;

  const [width, height] = [value(b, seen, 0xb0), value(b, seen, 0xba)];
  const [shownWidth, shownHeight] = [value(b, seen, 0x54b0) || width, value(b, seen, 0x54ba) || height];
  const heard = first(b, audio, 0xe1);
  // What the encoder put before the sound, in seconds.
  const before = value(b, audio, 0x56aa) / 1e9;
  const tracks = new Map([[value(b, video, 0xd7), false], [value(b, audio, 0xd7), true]]);
  const times = places.map((p) => p.time * tick);

  return {
    picture: { codec: config.codec, width, height, boxes: [boxOf(SETUPS[kind]!, setup!), ...colorsOf(b, first(b, seen, 0x55b0)), ...shapeOf(shownWidth * height, shownHeight * width)], late: lateOf(kind, setup!) },
    codec,
    channels: heard ? value(b, heard, 0x9f, 1) : 0,
    from(at, read) {
      const place = places[lastBefore(times, at)]!;
      const along = new Along(read, base + place.cluster);
      let clock = 0;
      let begun = false;

      /** The next thing in a cluster. Its head is mostly the head of a block. */
      const one = async (into: Piece[]): Promise<boolean> => {
        // (The last ones of a file may be shorter than this.)
        await along.fill(16);
        const e = element(along.rest, 0);
        if (!e) return false;
        if (e.id === CLUSTER) return along.skip(e.from), true;
        if (e.id !== 0xe7 && e.id !== BLOCK && e.id !== GROUP) return e.to < Infinity && (along.skip(e.to), true);
        const x = await along.take(e.to);
        if (!x) return false;
        if (e.id === 0xe7) return (clock = value(x, whole(x), 0xe7)), true;
        const block = e.id === BLOCK ? e : first(x, e, GROUPED);
        const [track, from] = (block && number(x, block.from)) || [];
        const sound = tracks.get(track!);
        if (!block || !from || sound == null) return true;
        const time = clock + ((u16(x, from) << 16) >> 16);
        const flags = x[from + 2]!;
        const key = e.id === BLOCK ? !!(flags & 0x80) : !first(x, e, 0xfb);
        // Before the picture it begins with come some of the last ones.
        if (!sound && !begun && !(begun = key && time >= place.time)) return true;
        const unpack = sound ? unpackSound! : unpackPicture!;
        for (const [i, part] of laced(x, { from: from + 3, to: block.to }, (flags >> 1) & 3).entries()) {
          const data = unpack(x.subarray(part.from, part.to));
          into.push({ sound, time: i ? undefined : time * tick - (sound ? before : 0), key, data: data instanceof Uint8Array ? data : await data });
        }
        return true;
      };

      return {
        start: place.time * tick,
        async next() {
          const some: Piece[] = [];
          do {
            if (!(await one(some))) return some.length ? some : undefined;
          } while (!some.length || (some.length < 64 && along.rest.length > 64 * 1024));
          return some;
        },
      };
    },
  };
}

/** The frames in a block: mostly one, but small ones may share it. `how`: 1 Xiph's way, 2 all of a size, 3 Matroska's own. */
export function laced(b: Uint8Array, { from, to }: Part, how: number): Part[] {
  if (!how) return [{ from, to }];
  const many = b[from++]! + 1;
  const sizes: number[] = [];
  if (how === 1)
    while (sizes.length < many - 1) {
      let n = 0;
      let x: number;
      do n += x = b[from++]!;
      while (x === 255);
      sizes.push(n);
    }
  else if (how === 3)
    while (sizes.length < many - 1) {
      const [n, end] = number(b, from) ?? [0, to];
      // From the second on it's how much larger or smaller than the last.
      const last = sizes.at(-1);
      sizes.push(last == null ? n : last + n - (2 ** (7 * (end - from) - 1) - 1));
      from = end;
    }
  else for (const each = (to - from) / many; sizes.length < many - 1; ) sizes.push(each);
  const parts = sizes.map((n) => ({ from, to: (from += n) }));
  return [...parts, { from, to }];
}

// ---------------------------------------------------------------- MP4

const ENTRIES: Record<string, number> = { 'ac-3': 0, 'ec-3': 1, dtsc: 2, dtse: 2, dtsh: 2, dtsl: 2, mlpa: 3 };
/** Picture and sound of a moment lie no further from each other than this. */
const APART = 24 * 1024 * 1024;

function inMp4(b: Uint8Array, sound: number): Frames | undefined {
  const all = [...boxes(b, whole(b))].filter((t) => t.type === 'trak');
  const kindOf = (t: Part) => {
    const kind = box(b, t, 'mdia', 'hdlr');
    return kind && text(b, kind.from + 8);
  };
  const entryOf = (t: Part) => {
    const names = box(b, t, 'mdia', 'minf', 'stbl', 'stsd');
    return names && boxAt(b, names.from + 8);
  };
  const video = all.find((t) => kindOf(t) === 'vide');
  const audio = all.filter((t) => kindOf(t) === 'soun')[sound];
  const [seen, heard] = [video && entryOf(video), audio && entryOf(audio)];
  const codec = heard && ENTRIES[heard.type];
  const [kind = '', about = ''] = (seen && MP4[seen.type]) || [];
  if (!video || !audio || !seen || codec == null || !SETUPS[kind]) return undefined;
  // Filmed with a phone held upright: nobody has those with such sound.
  const turned = box(b, video, 'tkhd');
  if (!turned || i32(b, turned.from + (b[turned.from] ? 52 : 40) + 4)) return undefined;
  const parts = [...boxes(b, { from: seen.from + 78, to: seen.to })];
  const setup = parts.find((x) => x.type === about);
  const config = setup && configOf(kind, b.subarray(setup.from, setup.to));
  const [frames, keys, sounds] = [samplesOf(b, video), samplesOf(b, video, true), samplesOf(b, audio)];
  if (!config || !frames || !keys || !sounds) return undefined;
  const near = (list: number[], t: number) => lastBefore(list, t);
  const middle = keys.starts[keys.starts.length >> 1]!;
  if (Math.abs(keys.places[keys.starts.length >> 1]! - sounds.places[near(sounds.starts, middle)]!) > APART) return undefined;

  return {
    picture: {
      codec: seen.type === 'hev1' ? config.codec.replace('hvc1', 'hev1') : config.codec,
      width: u16(b, seen.from + 24),
      height: u16(b, seen.from + 26),
      boxes: parts.filter((x) => x === setup || ['colr', 'pasp', 'mdcv', 'clli'].includes(x.type)).map((x) => boxOf(x.type, b.slice(x.from, x.to))),
      late: lateOf(kind, b.subarray(setup.from, setup.to)),
    },
    codec,
    channels: u16(b, heard!.from + 16),
    from(at, read) {
      const n = near(keys.starts, at);
      const start = keys.starts[n]!;
      let v = frames.places.indexOf(keys.places[n]!);
      // A little sooner: some decoders have to hear something first.
      let a = near(sounds.starts, start - 0.1);
      const along = new Along(read, Math.min(frames.places[v]!, sounds.places[a]!));
      const wanted = new Set(keys.places);
      return {
        start,
        async next() {
          const some: Piece[] = [];
          do {
            const [pv, pa] = [frames.places[v] ?? Infinity, sounds.places[a] ?? Infinity];
            if (pv === pa) break;
            const sound = pa < pv;
            const [of, i] = sound ? [sounds, a] : [frames, v];
            // What's here is given out, rather than waiting for more.
            if (some.length && !along.has(of.places[i]! - along.at + of.sizes[i]!)) break;
            if (sound) a++;
            else v++;
            along.skip(of.places[i]! - along.at);
            const data = await along.take(of.sizes[i]!);
            if (!data) break;
            some.push({ sound, time: of.starts[i], key: sound || wanted.has(pv), data });
          } while (some.length < 64);
          return some.length ? some : undefined;
        },
      };
    },
  };
}

// ---------------------------------------------------------------- what an MP4 says of a picture

/** The box with a decoder's setup. Matroska has what's in it, word for word. */
const SETUPS: Record<string, string> = { avc: 'avcC', hevc: 'hvcC', av1: 'av1C' };

export function boxOf(type: string, ...inside: Uint8Array[]): Uint8Array {
  const size = inside.reduce((n, x) => n + x.length, 8);
  const b = new Uint8Array(size);
  new DataView(b.buffer).setUint32(0, size);
  for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
  let at = 8;
  for (const x of inside) {
    b.set(x, at);
    at += x.length;
  }
  return b;
}

const words = (...n: [bytes: 1 | 2 | 4, value: number][]) => Uint8Array.from(n.flatMap(([bytes, value]) => Array.from({ length: bytes }, (_, i) => Math.floor(value / 256 ** (bytes - 1 - i)) % 256)));

/** The shape of a pixel, unless it's square. Two pixels more or less are rounding. */
function shapeOf(wide: number, high: number): Uint8Array[] {
  if (!wide || !high || Math.abs(wide / high - 1) < 0.003) return [];
  let [a, b] = [wide, high];
  while (b) [a, b] = [b, a % b];
  return [boxOf('pasp', words([4, wide / a], [4, high / a]))];
}

/** Matroska's colors, as an MP4 has them: which they are, and for HDR how bright the film gets. */
function colorsOf(b: Uint8Array, colors?: Part): Uint8Array[] {
  if (!colors) return [];
  const of = (id: number, otherwise = 2) => value(b, colors, id, otherwise);
  const out = [boxOf('colr', Uint8Array.of(...[...'nclx'].map((c) => c.charCodeAt(0))), words([2, of(0x55bb)], [2, of(0x55ba)], [2, of(0x55b1)], [1, of(0x55b9, 1) === 2 ? 128 : 0]))];
  const made = first(b, colors, 0x55d0);
  const real = (id: number) => {
    const e = made && first(b, made, id);
    const at = e && new DataView(b.buffer, b.byteOffset + e.from, e.to - e.from);
    return at?.byteLength === 4 ? at.getFloat32(0) : at?.byteLength === 8 ? at.getFloat64(0) : undefined;
  };
  // Green, blue, red, white; then the brightest and the darkest.
  const places = [0x55d3, 0x55d4, 0x55d5, 0x55d6, 0x55d1, 0x55d2, 0x55d7, 0x55d8].map(real);
  const [most, least] = [real(0x55d9), real(0x55da)];
  if (most != null && places.every((x) => x != null))
    out.push(boxOf('mdcv', words(...places.map((x) => [2, Math.round(x! * 50_000)] as [2, number]), [4, Math.round(most * 10_000)], [4, Math.round((least ?? 0) * 10_000)])));
  if (of(0x55bc, 0)) out.push(boxOf('clli', words([2, of(0x55bc, 0)], [2, of(0x55bd, 0)])));
  return out;
}
