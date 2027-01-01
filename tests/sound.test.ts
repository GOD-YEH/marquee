import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { indexOf } from '../src/film';
import { Decoder, decoders } from '../src/web/sound/decoder';
import { CODECS, framesOf, laced } from '../src/web/sound/frames';
import { Splice } from '../src/web/sound/splice';
import { TICKS } from '../src/web/sound/boxes';
import { block, el, flat, num, reading } from './support/films';

// The films in tests/films take 1.2 s: a picture with a key frame every 0.6 s, whose frames aren't in the order they're
// shown in, and a tone in each kind of sound.
const filmWith = (codec: string) => [...fs.readFileSync(path.join('tests/films', `${codec}.mkv`))];
const wasm = decoders(new WebAssembly.Module(fs.readFileSync('src/web/sound/sound.wasm')));

/** An MP4's boxes. */
function* boxes(b: Uint8Array): Generator<[string, Uint8Array]> {
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  for (let at = 0; at < b.length; at += v.getUint32(at)) yield [String.fromCharCode(...b.subarray(at + 4, at + 8)), b.subarray(at + 8, at + v.getUint32(at))];
}
const within = (b: Uint8Array, ...names: string[]): Uint8Array => names.reduce((x, n) => new Map(boxes(x)).get(n)!, b);

/** What a fragment says is in it: when it begins, and each sample's length, size, key and delay. */
function told(f: Uint8Array) {
  const run = within(f, 'moof', 'traf', 'trun');
  const v = new DataView(run.buffer, run.byteOffset, run.length);
  const time = within(f, 'moof', 'traf', 'tfdt');
  const at = Number(new DataView(time.buffer, time.byteOffset).getBigUint64(4));
  const samples = Array.from({ length: v.getUint32(4) }, (_, i) => 12 + i * 16).map((o) => ({ lasts: v.getUint32(o), size: v.getUint32(o + 4), key: v.getUint32(o + 8) === 0x02000000, later: v.getInt32(o + 12) }));
  const moof = new DataView(f.buffer, f.byteOffset).getUint32(0);
  assert.equal(v.getInt32(8), moof + 8, 'the samples are where it says');
  assert.equal(f.length, moof + 8 + samples.reduce((n, s) => n + s.size, 0));
  return { at, samples };
}

/** All of a film from a moment on: when each frame is shown, and how the sound goes on. */
async function play(file: number[], codec: string, at = 0, sound = 0) {
  const { read } = reading(file);
  const film = framesOf(await indexOf(read), sound, codec)!;
  const decoder = new Decoder(await wasm, film.codec, film.channels);
  const splice = new Splice(film, decoder, read);
  splice.from(at);
  const [shown, turns]: number[][] = [[], []];
  const keys: number[] = [];
  let [begins, heard, last] = [-1, 0, -1];
  for (let over = false; !over; ) {
    const p = await splice.next(0.3);
    over = p.over;
    assert(p.until >= last && (over || p.until >= last + 0.3));
    last = p.until;
    if (p.picture) {
      let { at, samples } = told(p.picture);
      if (turns.length) assert.equal(at, turns.at(-1), 'each goes on where the last one ended');
      else turns.push(at);
      for (const s of samples) {
        shown.push((at + s.later) / TICKS);
        if (s.key) keys.push((at + s.later) / TICKS);
        turns.push((at += s.lasts));
      }
    }
    if (p.sound) {
      const { at, samples } = told(p.sound);
      if (begins < 0) begins = at;
      assert.equal(at, begins + heard, 'and the sound too');
      heard += samples.reduce((n, s) => n + s.lasts, 0);
    }
  }
  const { rate, channels, bits } = decoder;
  const starts = { picture: splice.pictureStart, sound: splice.soundStart };
  decoder.close();
  return { shown: shown.sort((a, b) => a - b).map((t) => Math.round(t * 1000)), keys, begins: begins / rate, lasts: heard / rate, rate, channels, bits, type: splice.pictureType, ...starts };
}
const every = (from: number, to: number) => Array.from({ length: (to - from) / 40 }, (_, i) => from + i * 40);

for (const codec of CODECS)
  test(`${codec}: the whole film, picture and sound`, async () => {
    const p = await play(filmWith(codec), codec);
    assert.deepEqual(p.shown, every(0, 1200));
    assert.deepEqual(p.keys, [0, 0.6]);
    assert.equal(p.begins, 0);
    assert(Math.abs(p.lasts - 1.2) < 0.04, String(p.lasts));
    assert.deepEqual([p.rate, p.channels, p.bits], [48_000, 1, codec === 'dts' || codec === 'truehd' ? 24 : 16]);
    assert.match(p.type, /^video\/mp4; codecs="avc1\.[0-9A-F]{6}"$/);
    // Both beginnings have what a browser needs, down to what FLAC's decoder has to know.
    const about = within(p.sound, 'moov', 'trak', 'mdia', 'minf', 'stbl', 'stsd').subarray(8);
    const flac = about.subarray(8 + 28);
    assert.equal(String.fromCharCode(...about.subarray(4, 8)) + String.fromCharCode(...flac.subarray(4, 8)), 'fLaCdfLa');
    const setup = flac.subarray(16);
    assert.equal((setup[10]! << 12) | (setup[11]! << 4) | (setup[12]! >> 4), 48_000);
    assert(within(p.picture, 'moov', 'trak', 'mdia', 'minf', 'stbl', 'stsd').length > 100);
  });

test('from a moment on, it begins with the key frame before that, and the sound at the same time', async () => {
  for (const codec of CODECS) {
    const p = await play(filmWith(codec), codec, 0.9);
    assert.deepEqual(p.shown, every(600, 1200), codec);
    assert.equal(p.begins, 0.6);
    assert(Math.abs(p.lasts - 0.6) < 0.04, `${codec} ${p.lasts}`);
  }
});

test('a film that comes bit by bit is given out as it comes, and is the same', async () => {
  for (const codec of ['ac3', 'truehd']) {
    const file = filmWith(codec);
    const { read } = reading(file);
    let sent = 0;
    const flowing = async function* (from: number, to: number) {
      for (; from < Math.min(to, file.length); from += 700) {
        sent = Math.min(from + 700, to, file.length);
        yield Uint8Array.from(file.slice(from, sent));
      }
    };
    const film = framesOf(await indexOf(read), 0, codec)!;
    const splice = new Splice({ ...film, picture: { ...film.picture, late: 2 } }, new Decoder(await wasm, film.codec, film.channels), Object.assign(read, { flowing }));
    splice.from(0);
    const first = await splice.next(0.1);
    assert(first.until >= 0.1 && first.until < 0.4, String(first.until));
    assert(sent < file.length * 0.7, `${sent} of ${file.length}`);
    let frames = told(first.picture!).samples.length;
    for (let over = false; !over; ) {
      const p = await splice.next(0.3);
      over = p.over;
      if (p.picture) frames += told(p.picture).samples.length;
    }
    assert.equal(frames, 30);
  }
});

test('sound that’s missing for a while is silent there, and what follows is in its place', async () => {
  const file = filmWith('ac3');
  // Every block of the second track between 0.2 and 0.5 s, which begin as Dolby Digital does, goes to one that isn't there.
  let gone = 0;
  file.forEach((x, i) => {
    if (x !== 0x82 || file[i + 3] !== 0x80 || file[i + 4] !== 0x0b || file[i + 5] !== 0x77) return;
    const time = file[i + 1]! * 256 + file[i + 2]!;
    if (time > 200 && time < 500) (file[i] = 0x87), gone++;
  });
  assert(gone > 5);
  const p = await play(file, 'ac3');
  assert(Math.abs(p.lasts - 1.2) < 0.04, String(p.lasts));
  assert.deepEqual(p.shown, every(0, 1200));
});

test('several pieces of sound in one block', () => {
  const [a, b, c] = [3, 5, 4].map((n, i) => new Uint8Array(n).fill(i + 1)) as [Uint8Array, Uint8Array, Uint8Array];
  const same = (inside: number[], how: number, want: Uint8Array[]) => assert.deepEqual(laced(Uint8Array.from(inside), { from: 0, to: inside.length }, how).map((x) => inside.slice(x.from, x.to)), want.map((x) => [...x]));
  same([...a], 0, [a]);
  // Each one's size in front of them (Xiph), as differences (EBML), or all alike.
  same([2, 3, 5, ...a, ...b, ...c], 1, [a, b, c]);
  same([2, 0x83, 0x80 | (2 + 63), ...a, ...b, ...c], 3, [a, b, c]);
  same([1, ...a, ...a], 2, [a, a]);
});

test('films it can’t do are left to the server', async () => {
  const about = async (file: number[], sound = 0, codec = 'ac3') => framesOf(await indexOf(reading(file).read), sound, codec);
  const file = filmWith('ac3');
  assert(await about(file));
  assert.equal(await about(file, 1), undefined, 'no such track');
  assert.equal(await about(file, 0, 'dts'), undefined, 'another kind than the server says');
  // One with a picture that browsers don't take this way.
  const track = (n: number, kind: number, codec: string) => el(0xae, num(0xd7, n), num(0x83, kind), el(0x86, codec));
  const other = flat([el(0x1a45dfa3, el(0x4282, 'matroska')), el(0x18538067, el(0x1549a966, num(0x2ad7b1, 1_000_000)), el(0x1654ae6b, track(1, 1, 'V_MPEG2'), track(2, 2, 'A_AC3')), el(0x1c53bb6b, el(0xbb, num(0xb3, 0), el(0xb7, num(0xf7, 1), num(0xf1, 200)))), el(0x1f43b675, num(0xe7, 0), el(0xa3, block(1, 0, new Uint8Array(20)))))]);
  assert.equal(await about(other).catch(() => undefined), undefined);
});
