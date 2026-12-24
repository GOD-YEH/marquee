// Where a video's key frames are: read from the index in its file (Matroska and WebM, MP4 and MOV), without reading the
// video. A key frame can be decoded on its own, so the pictures over the timeline are made of these (stills.ts).
// Files without an index have none here, nor have other kinds: finding a moment in those means reading all before it.

/** Gives a piece of the file, `to` not included. It's shorter where the file ends. */
export type Read = (from: number, to: number) => Promise<Uint8Array>;

export interface KeyFrames {
  /** What a decoder has to know. */
  config: VideoDecoderConfig;
  /** The picture's proportions, as it's shown. */
  shape: { width: number; height: number };
  /** When each is on the screen, in seconds, in order. */
  times: number[];
  /** One of them, as the decoder takes it. One at a time. */
  frame(n: number): Promise<Uint8Array | undefined>;
}

/** An index is a few megabytes at most, a long film's too. */
const MOST = 64 * 1024 * 1024;

export async function keyFrames(read: Read): Promise<KeyFrames | undefined> {
  const file = new Pieces(read);
  const b = await file.from(0, 12);
  if (b.length < 12) return undefined;
  if (u32(b, 0) === EBML) return matroska(file);
  if (['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide'].includes(text(b, 4))) return mp4(file);
  return undefined;
}

/** The file, a piece at a time. The last one is kept, because an index is looked at a few bytes here and there. */
class Pieces {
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

function join(a: Uint8Array, b: Uint8Array) {
  const both = new Uint8Array(a.length + b.length);
  both.set(a);
  both.set(b, a.length);
  return both;
}

const u16 = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!;
const u32 = (b: Uint8Array, at: number) => u16(b, at) * 65536 + u16(b, at + 2);
const i32 = (b: Uint8Array, at: number) => u32(b, at) | 0;
const u64 = (b: Uint8Array, at: number) => u32(b, at) * 2 ** 32 + u32(b, at + 4);
const text = (b: Uint8Array, at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n));
const hex = (n: number, digits = 2) => n.toString(16).toUpperCase().padStart(digits, '0');
const two = (n: number) => String(n).padStart(2, '0');

/** A part of the file: where what's in it begins and ends, in the piece it was read from. */
interface Part {
  from: number;
  to: number;
}

function pick<T>(all: Iterable<T>, is: (x: T) => boolean) {
  for (const x of all) if (is(x)) return x;
  return undefined;
}

// ---------------------------------------------------------------- what the codecs are called (RFC 6381)

/** `about`: the codec's own setup, which both kinds of files carry in the same form. */
function configOf(kind: string, about: Uint8Array): VideoDecoderConfig | undefined {
  // The decoder keeps it, and what it was read from is much larger.
  const description = about.slice();
  if (kind === 'avc' && about.length > 6) return { codec: `avc1.${hex(about[1]!)}${hex(about[2]!)}${hex(about[3]!)}`, description };
  if (kind === 'hevc' && about.length > 22) {
    const space = ['', 'A', 'B', 'C'][about[1]! >> 6];
    let same = 0; // the profiles it goes with, last one first
    for (let i = 0; i < 32; i++) if ((u32(about, 2) >>> i) & 1) same += 2 ** (31 - i);
    const limits = [...about.subarray(6, 12)];
    while (limits.length && !limits.at(-1)) limits.pop();
    return { codec: ['hvc1', `${space}${about[1]! & 31}`, same.toString(16).toUpperCase(), `${about[1]! & 32 ? 'H' : 'L'}${about[12]}`, ...limits.map((n) => hex(n))].join('.'), description };
  }
  if (kind === 'av1' && about.length > 3) {
    const depth = about[2]! & 64 ? (about[2]! & 32 ? 12 : 10) : 8;
    return { codec: `av01.${about[1]! >> 5}.${two(about[1]! & 31)}${about[2]! & 128 ? 'H' : 'M'}.${two(depth)}` };
  }
  if (kind === 'vp9') return { codec: about.length > 6 ? `vp09.${two(about[4]!)}.${two(about[5]!)}.${two(about[6]! >> 4)}` : 'vp09.00.50.08' };
  if (kind === 'vp8') return { codec: 'vp8' };
  return undefined;
}

// ---------------------------------------------------------------- Matroska and WebM

const EBML = 0x1a45dfa3;
const SEGMENT = 0x18538067;
const CONTENTS = 0x114d9b74;
const INFO = 0x1549a966;
const TRACKS = 0x1654ae6b;
const CUES = 0x1c53bb6b;
const CLUSTER = 0x1f43b675;
const MATROSKA: Record<string, string> = { 'V_MPEG4/ISO/AVC': 'avc', 'V_MPEGH/ISO/HEVC': 'hevc', V_AV1: 'av1', V_VP9: 'vp9', V_VP8: 'vp8' };

interface Element extends Part {
  id: number;
}

/** The element at a place, if its head is all there. One whose length nobody knew when it was written never ends. */
function element(b: Uint8Array, at: number): Element | undefined {
  const [id, from] = number(b, at, false) ?? [];
  const [size, begin] = (from && number(b, from)) || [];
  return id != null && begin ? { id, from: begin, to: begin + size! } : undefined;
}

/** A number whose first bits say how many bytes it has, and where it ends. In an id those bits belong to it. */
function number(b: Uint8Array, at: number, bare = true): [n: number, end: number] | undefined {
  const bytes = Math.clz32(b[at] ?? 0) - 23;
  if (bytes > 8 || at + bytes > b.length) return undefined;
  let n = bare ? b[at]! & (255 >> bytes) : b[at]!;
  for (let i = 1; i < bytes; i++) n = n * 256 + b[at + i]!;
  return [bare && n === 2 ** (7 * bytes) - 1 ? Infinity : n, at + bytes];
}

function* elements(b: Uint8Array, { from, to }: Part): Generator<Element> {
  for (let e: Element | undefined; from < to && (e = element(b, from)); from = e.to) yield e;
}
const first = (b: Uint8Array, within: Part, id: number) => pick(elements(b, within), (e) => e.id === id);
/** The number in an element, or what it is when it isn't there. */
function value(b: Uint8Array, within: Part, id: number, otherwise = 0) {
  const e = first(b, within, id);
  return e ? unsigned(b, e) : otherwise;
}
function unsigned(b: Uint8Array, { from, to }: Part) {
  let n = 0;
  for (; from < to; from++) n = n * 256 + b[from]!;
  return n;
}

async function matroska(file: Pieces): Promise<KeyFrames | undefined> {
  const start = await file.from(0, 64);
  const segment = element(start, element(start, 0)!.to);
  if (segment?.id !== SEGMENT) return undefined;
  const base = segment.from;

  // What comes before the film, and what the list of contents says comes after it: the index, mostly.
  const parts = new Map<number, Uint8Array>();
  const elsewhere = new Map<number, number>();
  const take = async (at: number) => {
    const e = element(await file.from(at, 12), 0);
    if (!e || ![CONTENTS, INFO, TRACKS, CUES].includes(e.id) || e.to > MOST) return e;
    const b = await file.from(at, e.to);
    if (b.length < e.to) return undefined;
    if (e.id !== CONTENTS) parts.set(e.id, b.slice(e.from, e.to));
    else
      for (const seek of elements(b, e)) {
        const [id, where] = [value(b, seek, 0x53ab), value(b, seek, 0x53ac)];
        if (id === CONTENTS && !elsewhere.has(id)) (elsewhere.set(id, where), await take(base + where));
        else if (id) elsewhere.set(id, where);
      }
    return e;
  };
  for (let at = base; parts.size < 3; ) {
    const e = await take(at);
    if (!e || e.id === CLUSTER || e.to === Infinity) break;
    at += e.to;
  }
  for (const id of [INFO, TRACKS, CUES]) if (!parts.has(id) && elsewhere.has(id)) await take(base + elsewhere.get(id)!);
  const [info, tracks, cues] = [INFO, TRACKS, CUES].map((id) => parts.get(id));
  if (!tracks || !cues) return undefined;

  const all = (b: Uint8Array) => ({ from: 0, to: b.length });
  let track: { number: number; config: VideoDecoderConfig; shape: KeyFrames['shape']; unpack: (b: Uint8Array) => Uint8Array | Promise<Uint8Array> } | undefined;
  for (const t of elements(tracks, all(tracks))) {
    const name = first(tracks, t, 0x86);
    const kind = name && MATROSKA[text(tracks, name.from, name.to - name.from).replace(/\0+$/, '')];
    const about = first(tracks, t, 0x63a2);
    const config = kind && configOf(kind, about ? tracks.subarray(about.from, about.to) : new Uint8Array());
    if (value(tracks, t, 0x83) !== 1 || !config) continue;
    const picture = first(tracks, t, 0xe0);
    // As it's meant to be shown, or as it is.
    const [width, height] = [[0x54b0, 0xb0], [0x54ba, 0xba]].map(([shown, is]) => (picture ? value(tracks, picture, shown!) || value(tracks, picture, is!) : 0));
    const unpack = unpacking(tracks, first(tracks, t, 0x6d80));
    if (unpack && width && height) track = { number: value(tracks, t, 0xd7), config: { ...config, displayAspectWidth: width, displayAspectHeight: height }, shape: { width, height }, unpack };
    break;
  }
  if (!track) return undefined;
  const { number: ours, config, shape, unpack } = track;

  const points: { time: number; cluster: number; inside?: number }[] = [];
  for (const cue of elements(cues, all(cues)))
    for (const at of elements(cues, cue))
      if (at.id === 0xb7 && value(cues, at, 0xf7) === ours) {
        const inside = first(cues, at, 0xf0);
        points.push({ time: value(cues, cue, 0xb3), cluster: value(cues, at, 0xf1), inside: inside && unsigned(cues, inside) });
        break;
      }
  if (!points.length) return undefined;
  points.sort((a, b) => a.time - b.time);
  const tick = (info ? value(info, all(info), 0x2ad7b1, 1e6) : 1e6) / 1e9;

  // How far a key frame reaches into its cluster, by the ones before it. So it mostly comes in one piece.
  let ahead = 256 * 1024;
  return {
    config,
    shape,
    times: points.map((p) => p.time * tick),
    async frame(n) {
      const { time, cluster, inside } = points[n]!;
      const top = base + cluster;
      const c = element(await file.from(top, 12, ahead), 0);
      if (c?.id !== CLUSTER) return undefined;
      let clock = 0;
      for (let at = c.from + (inside ?? 0); at < c.to; ) {
        const b = await file.from(top + at, 64, ahead);
        const e = element(b, 0);
        if (!e) return undefined;
        if (e.id === 0xe7) clock = unsigned(b, e);
        const block = e.id === 0xa3 ? e : e.id === 0xa0 ? first(b, e, 0xa1) : undefined;
        const [of, from] = (block && number(b, block.from)) || [];
        // Its time is counted from the cluster's, and may be before it.
        if (block && from && of === ours && (inside != null || clock + ((u16(b, from) << 16) >> 16) >= time)) {
          ahead = Math.round(Math.min(4 * 1024 * 1024, Math.max(ahead * 0.8, 64 * 1024, (at + block.to) * 1.2)));
          const whole = await file.from(top + at, block.to, 0);
          return whole.length < block.to || b[from + 2]! & 6 ? undefined : unpack(whole.slice(from + 3, block.to));
        }
        at += e.to;
      }
      return undefined;
    },
  };
}

/** How to get what's in a block, when it was made smaller to be stored: by zlib, or by leaving out bytes they all begin with. */
function unpacking(b: Uint8Array, encodings?: Part) {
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

const MP4: Record<string, [kind: string, about: string]> = {
  avc1: ['avc', 'avcC'],
  avc3: ['avc', 'avcC'],
  hvc1: ['hevc', 'hvcC'],
  hev1: ['hevc', 'hvcC'],
  av01: ['av1', 'av1C'],
  vp09: ['vp9', 'vpcC'],
  vp08: ['vp8', 'vpcC'],
};

interface Box extends Part {
  type: string;
}

function boxAt(b: Uint8Array, at: number): Box {
  const size = u32(b, at);
  return { type: text(b, at + 4), from: at + (size === 1 ? 16 : 8), to: at + (size === 1 ? u64(b, at + 8) : size || Infinity) };
}
function* boxes(b: Uint8Array, { from, to }: Part): Generator<Box> {
  for (let x: Box; from + 8 <= to && (x = boxAt(b, from)).to > from; from = x.to) yield x;
}
/** A box in a box in a box, by their names. */
const box = (b: Uint8Array, within: Part | undefined, ...types: string[]) => types.reduce<Part | undefined>((p, type) => p && pick(boxes(b, p), (x) => x.type === type), within);

async function mp4(file: Pieces): Promise<KeyFrames | undefined> {
  for (let at = 0; ; ) {
    const b = await file.from(at, 16);
    if (b.length < 16) return undefined;
    const x = boxAt(b, 0);
    if (x.type === 'moov' && x.to < MOST) {
      const moov = (await file.from(at, x.to)).subarray(x.from, x.to);
      for (const t of boxes(moov, { from: 0, to: moov.length })) {
        const found = t.type === 'trak' && fromTrack(file, moov, t);
        if (found) return found;
      }
      return undefined;
    }
    if (x.to === Infinity || x.to < 8) return undefined;
    at += x.to;
  }
}

function fromTrack(file: Pieces, b: Uint8Array, track: Box): KeyFrames | undefined {
  const media = box(b, track, 'mdia');
  const [kind, head] = [box(b, media, 'hdlr'), box(b, media, 'mdhd')];
  const table = box(b, media, 'minf', 'stbl');
  if (!kind || !head || !table || text(b, kind.from + 8) !== 'vide') return undefined;
  const [names, sizes, chunks, places, long, lengths, shifts, keys] = ['stsd', 'stsz', 'stsc', 'stco', 'co64', 'stts', 'ctts', 'stss'].map((type) => box(b, table, type));
  if (!names || !sizes || !chunks || !(places || long) || !lengths) return undefined;

  const entry = boxAt(b, names.from + 8);
  const [codec, about] = MP4[entry.type] ?? [];
  const within = { from: entry.from + 78, to: entry.to };
  const setup = about && box(b, within, about);
  const config = codec && setup && configOf(codec, b.subarray(setup.from, setup.to));
  if (!config) return undefined;
  // Its pixels needn't be square.
  const pixel = box(b, within, 'pasp');
  const [width, height] = [24, 26].map((at, i) => u16(b, entry.from + at) * (pixel ? u32(b, pixel.from + 4 * i) : 1)) as [number, number];
  if (pixel) Object.assign(config, { displayAspectWidth: width, displayAspectHeight: height });
  // A phone held upright films lying on its side, and says so.
  const turned = box(b, track, 'tkhd');
  const matrix = turned && turned.from + (b[turned.from] ? 52 : 40);
  const rotation = matrix ? (Math.round(Math.atan2(i32(b, matrix + 4), i32(b, matrix)) / (Math.PI / 2)) * 90 + 360) % 360 : 0;
  if (rotation) Object.assign(config, { rotation });

  // Which frames, by their number from 0. Without a list every one of them is.
  const same = u32(b, sizes.from + 4);
  const frames = u32(b, sizes.from + 8);
  const wanted = keys ? Array.from({ length: u32(b, keys.from + 4) }, (_, i) => u32(b, keys.from + 8 + 4 * i) - 1) : Array.from({ length: frames }, (_, i) => i);
  const sizeOf = (n: number) => same || u32(b, sizes.from + 12 + 4 * n);

  // Where they are: frames lie in chunks, and runs of chunks hold as many.
  const at: number[] = [];
  const count = u32(b, (places ?? long)!.from + 4);
  const runs = u32(b, chunks.from + 4);
  for (let chunk = 0, run = 0, frame = 0; chunk < count && at.length < wanted.length; chunk++) {
    while (run + 1 < runs && u32(b, chunks.from + 8 + 12 * (run + 1)) <= chunk + 1) run++;
    const end = Math.min(frames, frame + u32(b, chunks.from + 12 + 12 * run));
    let place = places ? u32(b, places.from + 8 + 4 * chunk) : u64(b, long!.from + 8 + 8 * chunk);
    if (wanted[at.length]! < end) for (let n = frame; n < end; place += sizeOf(n++)) if (n === wanted[at.length]) at.push(place);
    frame = end;
  }

  // And when. Both lists say for how many frames in a row something holds.
  const each = (list: Part, tell: (key: number, into: number, what: number) => void, done: (frames: number, what: number) => void = () => undefined) => {
    for (let i = 0, k = 0, n = 0; i < u32(b, list.from + 4); i++) {
      const [many, what] = [u32(b, list.from + 8 + 8 * i), i32(b, list.from + 12 + 8 * i)];
      for (; k < at.length && wanted[k]! < n + many; k++) tell(k, wanted[k]! - n, what);
      n += many;
      done(many, what);
    }
  };
  const times: number[] = [];
  let clock = 0;
  each(lengths, (k, into, length) => (times[k] = clock + into * length), (many, length) => (clock += many * length));
  if (shifts) each(shifts, (k, _into, by) => (times[k]! += by));
  // Where the film begins in all that, or -1 for a gap before it.
  const edits = box(b, track, 'edts', 'elst');
  const begin = edits && u32(b, edits.from + 4) ? Math.max(0, b[edits.from] ? i32(b, edits.from + 16) * 2 ** 32 + u32(b, edits.from + 20) : i32(b, edits.from + 12)) : 0;
  const second = u32(b, head.from + (b[head.from] ? 20 : 12));
  const known = Math.min(at.length, times.length);
  if (!known || !second) return undefined;

  return {
    config,
    shape: rotation % 180 ? { width: height, height: width } : { width, height },
    times: times.slice(0, known).map((t) => (t - begin) / second),
    async frame(n) {
      const size = sizeOf(wanted[n]!);
      const data = await file.from(at[n]!, size, 0);
      return data.length < size ? undefined : data.slice(0, size);
    },
  };
}
