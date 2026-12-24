// Video files made by hand for the tests, a few bytes long: Matroska's elements and MP4's boxes.

export type Bytes = number | string | Uint8Array | Bytes[];
export const flat = (x: Bytes): number[] => (typeof x === 'number' ? [x] : typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : x instanceof Uint8Array ? [...x] : x.flatMap(flat));
export const big = (n: number, bytes: number) => Array.from({ length: bytes }, (_, i) => Math.floor(n / 256 ** (bytes - 1 - i)) % 256);
export const u16 = (n: number) => big(n, 2);
export const u32 = (n: number) => big(n < 0 ? n + 2 ** 32 : n, 4);

/** Reads a file that's in memory, counting how often and how much. */
export function reading(file: number[], end = 0) {
  const all = new Uint8Array(file.length + end);
  all.set(file);
  const asked: [from: number, to: number][] = [];
  return { asked, read: async (from: number, to: number) => (asked.push([from, to]), all.slice(from, to)) };
}

// ---------------------------------------------------------------- Matroska

export const id = (n: number) => big(n, Math.ceil(Math.log2(n + 1) / 8));
export const el = (n: number, ...body: Bytes[]): number[] => {
  const b = flat(body);
  return [...id(n), 1, ...big(b.length, 7), ...b];
};
export const num = (n: number, value: number) => el(n, big(value, 4));
/** A block of a track: when, counted from its cluster, and what's in it. */
export const block = (track: number, time: number, data: Uint8Array, flags = 0x80) => [0x80 | track, ...u16(time & 0xffff), flags, ...data];
export const HEAD = el(0x1a45dfa3, el(0x4282, 'matroska'));

export const bytes = (s: string) => new TextEncoder().encode(s);

/** What a track says, from when and for how long, in milliseconds. */
export interface Said {
  at: number;
  lasts: number;
  text: string;
}
export const SAID: Said[] = [
  { at: 1000, lasts: 1500, text: 'Good evening.' },
  { at: 2500, lasts: 2000, text: '<i>Who’s there?</i>\r\n晚上好' },
  { at: 61_000, lasts: 1000, text: 'It’s late & cold.' },
  { at: 61_200, lasts: 3000, text: 'x'.repeat(900) },
];

const SRT = 'S_TEXT/UTF8';
const track = (n: number, kind: number, codec: string, ...more: Bytes[]) => el(0xae, num(0xd7, n), num(0x73c5, 700 + n), num(0x83, kind), el(0x86, codec), more);
/** A size as short as it can be written, as most programs do for a cluster. */
const short = (n: number) => (n < 127 ? [0x80 | n] : n < 16_383 ? [0x40 | (n >> 8), n & 255] : [0x10 | (n >>> 24), ...big(n % 2 ** 24, 3)]);

/** A film with a picture, sound, and subtitles as its third stream. A cluster takes a minute, and has much more in it than what's said. */
export function film(lines = SAID, how: { codec?: string; about?: Bytes; single?: boolean; near?: boolean; ends?: boolean; small?: boolean; pack?: (x: Uint8Array) => Uint8Array; tags?: number; off?: number } = {}) {
  const { codec = SRT, about = [], single = false, near = true, ends = true, small = false, pack = (x) => x, tags, off = 0 } = how;
  const info = el(0x1549a966, num(0x2ad7b1, 1_000_000));
  // One of a kind that isn't counted as a stream is among them.
  const tracks = el(0x1654ae6b, track(1, 1, 'V_VP9'), track(9, 16, 'X'), track(2, 2, 'A_AAC'), track(3, 17, codec, about));
  const contents = (places: number[]) => el(0x114d9b74, places.map((at, i) => el(0x4dbb, el(0x53ab, id([0x1c53bb6b, 0x1254c367][i]!)), num(0x53ac, at))));
  const start = contents([0, 0]).length + info.length + tracks.length;
  const other = (n: number) => el(0xa3, block(2, 0, new Uint8Array(small ? 20 : n).fill(0xa0)));
  let clusters: number[] = [];
  const cues: number[] = [];
  for (const minute of new Set(lines.map((s) => Math.floor(s.at / 60_000)))) {
    let inside = flat([num(0xe7, minute * 60_000), other(70_000)]);
    for (const s of lines.filter((x) => Math.floor(x.at / 60_000) === minute)) {
      cues.push(...el(0xbb, num(0xb3, s.at), el(0xb7, num(0xf7, 3), num(0xf1, start + clusters.length), near ? num(0xf0, inside.length + off) : [], ends ? num(0xb2, s.lasts) : [])));
      const b = block(3, s.at - minute * 60_000, pack(bytes(s.text)), 0);
      inside = inside.concat(single ? el(0xa3, b) : el(0xa0, el(0xa1, b), num(0x9b, s.lasts)), other(40_000));
    }
    clusters = clusters.concat(id(0x1f43b675), small ? short(inside.length) : [1, ...big(inside.length, 7)], inside);
  }
  const index = el(0x1c53bb6b, cues);
  const count = tags == null ? [] : el(0x1254c367, el(0x7373, el(0x63c0, num(0x63c5, 703)), el(0x67c8, el(0x45a3, 'NUMBER_OF_FRAMES'), el(0x4487, String(tags)))));
  const at = start + clusters.length;
  return flat([HEAD, el(0x18538067, contents([at, at + index.length]), info, tracks, clusters, index, count)]);
}

// ---------------------------------------------------------------- MP4

export const box = (type: string, ...body: Bytes[]): number[] => {
  const b = flat(body);
  return [...u32(b.length + 8), ...flat(type), ...b];
};
export const full = (type: string, version: number, ...body: Bytes[]) => box(type, version, 0, 0, 0, body);
export const table = (type: string, rows: number[][], word: (n: number) => Bytes = u32) => full(type, 0, u32(rows.length), rows.flat().map(word));
