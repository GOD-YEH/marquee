// A video as a browser takes it piece by piece (Media Source Extensions): fragments of an MP4 with the picture as it is in
// the film, and others with the sound as FLAC.
import { boxOf, type Picture } from './frames';

/** So many ticks a second in the picture's times. Everything films are made in goes into it, or nearly. */
export const TICKS = 90_000;

const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const zero = (n: number) => new Array<number>(n).fill(0);
const bytes = (...x: (number | number[])[]) => Uint8Array.from(x.flat());
const box = (type: string, ...inside: (Uint8Array | number[])[]) => boxOf(type, ...inside.map((x) => (x instanceof Uint8Array ? x : Uint8Array.from(x))));

/** Nothing is turned or made larger. */
const AS_IT_IS = [65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000].flatMap(u32);

/** The beginning of a stream, which says what's in it. */
function start(ticks: number, kind: string, what: Uint8Array, head: Uint8Array, width = 0, height = 0) {
  const name = kind === 'vide' ? 'Picture\0' : 'Sound\0';
  const table = box('stbl', box('stsd', u32(0), u32(1), what), box('stts', zero(8)), box('stsc', zero(8)), box('stsz', zero(12)), box('stco', zero(8)));
  const media = box(
    'mdia',
    box('mdhd', zero(12), u32(ticks), zero(4), [0x55, 0xc4], zero(2)),
    box('hdlr', zero(8), [...kind].map((c) => c.charCodeAt(0)), zero(12), [...name].map((c) => c.charCodeAt(0))),
    box('minf', head, box('dinf', box('dref', u32(0), u32(1), box('url ', u32(1)))), table),
  );
  const track = box('trak', box('tkhd', u32(3), zero(8), u32(1), zero(20), kind === 'soun' ? [1, 0] : [0, 0], zero(2), AS_IT_IS, u32(width * 65536), u32(height * 65536)), media);
  const film = box('moov', box('mvhd', zero(12), u32(1000), zero(4), u32(65536), [1, 0], zero(10), AS_IT_IS, zero(24), u32(2)), track, box('mvex', box('trex', u32(0), u32(1), u32(1), zero(12))));
  return together(box('ftyp', [...'iso6'].map((c) => c.charCodeAt(0)), u32(1), [...'iso6mp41'].map((c) => c.charCodeAt(0))), film);
}

/** What a picture's kind is called in an MP4: its codec's own name. */
export function pictureStart({ codec, width, height, boxes }: Picture) {
  const what = box(codec.slice(0, 4), zero(6), u16(1), zero(16), u16(width), u16(height), u32(72 * 65536), u32(72 * 65536), zero(4), u16(1), zero(32), u16(24), [255, 255], ...boxes);
  return start(TICKS, 'vide', what, box('vmhd', u32(1), zero(8)), width, height);
}

/** `setup`: what FLAC's decoder has to know first (STREAMINFO). */
export function soundStart(rate: number, channels: number, bits: number, setup: Uint8Array) {
  const about = box('dfLa', u32(0), [0x80, 0, 0, setup.length], setup);
  const what = box('fLaC', zero(6), u16(1), zero(8), u16(channels), u16(bits), zero(4), u32(rate < 65536 ? rate * 65536 : 0), about);
  return start(rate, 'soun', what, box('smhd', zero(8)));
}

/** A frame or a block of sound. Everything in ticks. */
export interface Sample {
  data: Uint8Array;
  lasts: number;
  key: boolean;
  /** How much later it's shown than its turn to be decoded comes. */
  later: number;
}

/** Some of them, from a moment on. */
export function fragment(number: number, at: number, samples: Sample[]) {
  const head = (data: number) =>
    box(
      'moof',
      box('mfhd', u32(0), u32(number)),
      box(
        'traf',
        box('tfhd', u32(0x020000), u32(1)),
        box('tfdt', u32(0x01000000), u32(Math.floor(at / 2 ** 32)), u32(at % 2 ** 32)),
        box(
          'trun',
          bytes(u32(0x01000f01), u32(samples.length), u32(data), ...samples.map((s) => [...u32(s.lasts), ...u32(s.data.length), ...u32(s.key ? 0x02000000 : 0x01010000), ...u32(s.later)])),
        ),
      ),
    );
  // Where the data begins is counted from the front, which doesn't change with it.
  const front = head(head(0).length + 8);
  const size = samples.reduce((n, s) => n + s.data.length, 8);
  return together(front, bytes(u32(size), [...'mdat'].map((c) => c.charCodeAt(0))), ...samples.map((s) => s.data));
}

export function together(...parts: Uint8Array[]) {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}
