// Where a video's key frames are: read from the index in its file (film.ts), without reading the video. A key frame can be
// decoded on its own, so the pictures over the timeline are made of these (overlay/stills.ts).
// Files without an index have none here, nor have other kinds: finding a moment in those means reading all before it.
import {
  BLOCK, box, boxAt, boxes, CLUSTER, codecOf, element, elements, first, firstIn, GROUP, GROUPED, i32, indexOf, number, Pieces, pick, placesOf, samplesOf, text,
  u16, u32, unpacking, unsigned, value, whole, type Box, type Index, type Matroska, type Parted, type Read,
} from './film';

export interface KeyFrames {
  /** What a decoder has to know. */
  config: VideoDecoderConfig;
  /** The picture's proportions, as it's shown. */
  shape: { width: number; height: number };
  /** When each is on the screen, in seconds, in order. */
  times: number[];
  /** A browser reads the video's first fifty pictures before it shows any, wherever it begins: the file doesn't say in which order they're shown. */
  fromStart?: boolean;
  /** One of them, as the decoder takes it. One at a time. */
  frame(n: number): Promise<Uint8Array | undefined>;
}

export async function keyFrames(read: Read, asked: Promise<Index | undefined> = indexOf(read)): Promise<KeyFrames | undefined> {
  const index = await asked;
  const file = new Pieces(read);
  if (index?.kind === 'matroska') return inMatroska(file, index.film);
  return index && inMp4(file, index.moov, index.parted);
}

/** The most that a browser reads of a video's first pictures: this, or so many seconds of it if that's less. */
const FIRST = 5_000_000;
const FIRST_S = 2.5;
export const firstOf = (second: number) => Math.min(FIRST, Math.round(second * FIRST_S));

/**
 * Reads what a player needs of a film after its index: the key frame it begins from at `at` seconds, and the video's first
 * pictures where it asks for those. `second`: how many bytes one takes.
 */
export async function readStart(film: KeyFrames, read: Read, at: number, second: number) {
  await film.frame(lastBefore(film.times, at));
  if (film.fromStart) await read(0, firstOf(second));
}

/** Which key frame a moment is shown by: the last one up to it, as it's mostly of the same shot. */
export function lastBefore(times: number[], t: number) {
  let [from, to] = [0, times.length];
  while (to - from > 1) {
    const middle = (from + to) >> 1;
    if (times[middle]! <= t) from = middle;
    else to = middle;
  }
  return from;
}

/** A key frame further back than this isn't what somebody meant who asked for a moment. In most films there's one every ten seconds or sooner. */
export const NEAR = 12;

/**
 * Where to go for a moment that isn't loaded yet: to the key frame before it, which is there at once. For any other place
 * all from there on has to be loaded first, and decoded. `from`: where the video is now. Going on from there never takes
 * it back.
 */
export function quickly(times: number[] | undefined, t: number, from?: number): number {
  const key = times?.length ? times[lastBefore(times, t)]! : Infinity;
  if (key > t || t - key > NEAR || (from != null && from < t && key <= from)) return t;
  // A hair later, or rounding makes it the one before.
  return Math.min(t, key + 0.001);
}

// ---------------------------------------------------------------- what the codecs are called (RFC 6381)

const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
const two = (n: number) => String(n).padStart(2, '0');

/** `about`: the codec's own setup, which both kinds of files carry in the same form. */
export function configOf(kind: string, about: Uint8Array): VideoDecoderConfig | undefined {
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

/** Nothing decodes more frames than this before one that's shown earlier. */
const LATE = 16;

/**
 * The most frames a film has decoded before one that's shown earlier. HEVC says so in its setup, and AV1 has each in its
 * place already. H.264 mostly says it too, but behind much that isn't of use here.
 */
export function lateOf(kind: string, about: Uint8Array): number {
  if (kind === 'av1') return 0;
  if (kind !== 'hevc') return LATE;
  try {
    for (let at = 23, arrays = about[22]!; arrays; arrays--) {
      const type = about[at]! & 63;
      let many = u16(about, at + 1);
      for (at += 3; many; many--) {
        const size = u16(about, at);
        if (type === 33) return Math.min(LATE, lateInSetup(about.subarray(at + 4, at + 2 + size)));
        at += 2 + size;
      }
    }
  } catch {
    // It's written in a way this doesn't know.
  }
  return LATE;
}

/** The same, in HEVC's "sequence parameter set" (H.265, 7.3.2.2). */
function lateInSetup(packed: Uint8Array): number {
  // After two zeros there may be a three that only keeps them from looking like a beginning.
  const b = packed.filter((x, i) => !(x === 3 && i > 1 && !packed[i - 1] && !packed[i - 2]));
  let at = 0;
  const bits = (n: number) => {
    if (at + n > b.length * 8) throw new Error('It ends before that');
    let x = 0;
    for (; n; n--, at++) x = x * 2 + ((b[at >> 3]! >> (7 - (at & 7))) & 1);
    return x;
  };
  /** A number with as many zeros before it as it has bits after the first. */
  const count = () => {
    let n = 0;
    while (!bits(1)) n++;
    return 2 ** n - 1 + bits(n);
  };
  bits(4);
  const layers = bits(3);
  bits(1 + 96);
  const has = Array.from({ length: layers }, () => [bits(1), bits(1)]);
  if (layers) bits(2 * (8 - layers));
  for (const [profile, level] of has) bits(88 * profile! + 8 * level!);
  count();
  if (count() === 3) bits(1);
  count(), count();
  if (bits(1)) for (let i = 0; i < 4; i++) count();
  count(), count(), count();
  const each = bits(1);
  let late = 0;
  for (let i = each ? 0 : layers; i <= layers; i++) count(), (late = count()), count();
  return late;
}

// ---------------------------------------------------------------- Matroska and WebM

export const MATROSKA: Record<string, string> = { 'V_MPEG4/ISO/AVC': 'avc', 'V_MPEGH/ISO/HEVC': 'hevc', V_AV1: 'av1', V_VP9: 'vp9', V_VP8: 'vp8' };

function inMatroska(file: Pieces, film: Matroska): KeyFrames | undefined {
  const { base, tick, tracks } = film;
  let track: { kind: string; number: number; config: VideoDecoderConfig; shape: KeyFrames['shape']; unpack: (b: Uint8Array) => Uint8Array | Promise<Uint8Array> } | undefined;
  for (const t of elements(tracks, whole(tracks))) {
    const kind = MATROSKA[codecOf(tracks, t)];
    const about = first(tracks, t, 0x63a2);
    const config = kind && configOf(kind, about ? tracks.subarray(about.from, about.to) : new Uint8Array());
    if (value(tracks, t, 0x83) !== 1 || !config) continue;
    const picture = first(tracks, t, 0xe0);
    // As it's meant to be shown, or as it is.
    const [width, height] = [[0x54b0, 0xb0], [0x54ba, 0xba]].map(([shown, is]) => (picture ? value(tracks, picture, shown!) || value(tracks, picture, is!) : 0));
    const unpack = unpacking(tracks, first(tracks, t, 0x6d80));
    if (unpack && width && height) track = { kind: kind!, number: value(tracks, t, 0xd7), config: { ...config, displayAspectWidth: width, displayAspectHeight: height }, shape: { width, height }, unpack };
    break;
  }
  if (!track) return undefined;
  const { kind, number: ours, config, shape, unpack } = track;

  const points = placesOf(film, ours);
  if (!points.length) return undefined;

  // How far a key frame reaches into its cluster, by the ones before it. So it mostly comes in one piece.
  let ahead = 256 * 1024;
  return {
    config,
    shape,
    times: points.map((p) => p.time * tick),
    fromStart: kind === 'avc',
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
        const block = e.id === BLOCK ? e : e.id === GROUP ? first(b, e, GROUPED) : undefined;
        const [of, from] = (block && number(b, block.from)) || [];
        // Its time is counted from the cluster's, and may be before it.
        if (block && from && of === ours && (inside != null || clock + ((u16(b, from) << 16) >> 16) >= time)) {
          ahead = Math.round(Math.min(4 * 1024 * 1024, Math.max(ahead * 0.8, 64 * 1024, (at + block.to) * 1.2)));
          const all = await file.from(top + at, block.to, 0);
          return all.length < block.to || b[from + 2]! & 6 ? undefined : unpack(all.slice(from + 3, block.to));
        }
        at += e.to;
      }
      return undefined;
    },
  };
}

// ---------------------------------------------------------------- MP4 and MOV

export const MP4: Record<string, [kind: string, about: string]> = {
  avc1: ['avc', 'avcC'],
  avc3: ['avc', 'avcC'],
  hvc1: ['hevc', 'hvcC'],
  hev1: ['hevc', 'hvcC'],
  av01: ['av1', 'av1C'],
  vp09: ['vp9', 'vpcC'],
  vp08: ['vp8', 'vpcC'],
};

function inMp4(file: Pieces, moov: Uint8Array, parted?: Parted[]): KeyFrames | undefined {
  for (const t of boxes(moov, whole(moov))) {
    const found = t.type === 'trak' && fromTrack(file, moov, t, parted);
    if (found) return found;
  }
  return undefined;
}

function fromTrack(file: Pieces, b: Uint8Array, track: Box, parted: Parted[] = []): KeyFrames | undefined {
  const media = box(b, track, 'mdia');
  const kind = box(b, media, 'hdlr');
  const names = box(b, media, 'minf', 'stbl', 'stsd');
  if (!kind || !names || text(b, kind.from + 8) !== 'vide') return undefined;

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

  const shape = rotation % 180 ? { width: height, height: width } : { width, height };
  const id = turned ? u32(b, turned.from + (b[turned.from] ? 20 : 12)) : 0;
  const parts = parted.filter((p) => p.track === id);
  if (parts.length) {
    const usual = pick(boxes(b, box(b, whole(b), 'mvex')!), (x) => x.type === 'trex' && u32(b, x.from + 4) === id);
    return { config, shape, times: parts.map((p) => p.start), frame: (n) => firstIn(file, parts[n]!.at, id, usual && u32(b, usual.from + 16)) };
  }

  const frames = samplesOf(b, track, true);
  if (!frames) return undefined;
  return {
    config,
    shape,
    times: frames.starts,
    async frame(n) {
      const size = frames.sizes[n]!;
      const data = await file.from(frames.places[n]!, size, 0);
      return data.length < size ? undefined : data.slice(0, size);
    },
  };
}
