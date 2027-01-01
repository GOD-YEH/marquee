import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { keyFrames, lastBefore, lateOf, quickly, readStart, type KeyFrames } from '../src/keyframes';
import { roomFor } from '../src/overlay/stills';
import { indexOf as indexOfParts } from '../electron/pieces';
import { big, block, box, el, flat, full, HEAD, id, num, reading, table, u16, u32, type Bytes } from './support/films';

/** A frame's bytes: they say which one it is. */
const frame = (n: number, length = 40) => new Uint8Array(length).fill(n);

/** How the picture is turned: a member TypeScript doesn't know yet. */
const turned = (f: KeyFrames | undefined) => (f!.config as { rotation?: number }).rotation;

const AVC = [1, 0x64, 0, 0x28, 0xff, 0xe1, 0, 4, 1, 2, 3, 4];

// ---------------------------------------------------------------- Matroska

const video = (more: Bytes = [], size: Bytes = [num(0xb0, 1920), num(0xba, 1080)]) =>
  el(0xae, num(0xd7, 1), num(0x83, 1), el(0x86, 'V_MPEG4/ISO/AVC'), el(0x63a2, AVC), el(0xe0, size), more);
const audio = el(0xae, num(0xd7, 2), num(0x83, 2), el(0x86, 'A_AAC'));

/** The clusters start 5 s apart; in each a sound block, a picture from before the key frame, the key frame and the one after. */
function matroska({ first = false, near = false, group = false, tracks = [audio, video()] as Bytes, pack = (x: Uint8Array): Uint8Array => x, flags = 0x80 } = {}) {
  const clusters = [0, 1, 2].map((n) => {
    const key = block(1, 40, pack(frame(10 + n, 300)), flags);
    const before = [num(0xe7, n * 5000), el(0xa3, block(2, 0, frame(99, 20))), el(0xa3, block(1, 0, frame(50 + n)))].flat();
    return { inside: before.length, all: el(0x1f43b675, before, group ? el(0xa0, el(0xa1, key), num(0x9b, 40)) : el(0xa3, key), el(0xa3, block(1, 80, frame(70 + n)))) };
  });
  const info = el(0x1549a966, num(0x2ad7b1, 1_000_000));
  const about = el(0x1654ae6b, tracks);
  const cues = (at: number) => {
    let place = at;
    return el(
      0x1c53bb6b,
      clusters.map((c, n) => {
        const cue = el(0xbb, num(0xb3, n * 5000 + 40), el(0xb7, num(0xf7, 2), num(0xf1, 0)), el(0xb7, num(0xf7, 1), num(0xf1, place), near ? num(0xf0, c.inside) : []));
        place += c.all.length;
        return cue;
      }),
    );
  };
  const contents = (at: number) => el(0x114d9b74, el(0x4dbb, el(0x53ab, id(0x1c53bb6b)), num(0x53ac, at)));
  const film = clusters.flatMap((c) => c.all);
  const start = contents(0).length + info.length + about.length;
  const body = first ? [contents(start), info, about, cues(start + cues(0).length), film] : [contents(start + film.length), info, about, film, cues(start)];
  return flat([HEAD, el(0x18538067, body)]);
}
/** What each key frame is filled with, when it's whole. */
async function pictures(f: KeyFrames | undefined) {
  const got: (number | undefined)[] = [];
  for (const n of f!.times.keys()) {
    const data = await f!.frame(n);
    got.push(data?.length === 300 && new Set(data).size === 1 ? data[0] : undefined);
  }
  return got;
}

test('Matroska: the key frames of the index, wherever that is', async () => {
  for (const first of [false, true]) {
    const { read } = reading(matroska({ first }));
    const f = await keyFrames(read);
    assert.equal(f?.config.codec, 'avc1.640028');
    assert.deepEqual([...(f!.config.description as Uint8Array)], AVC);
    assert.deepEqual(f!.shape, { width: 1920, height: 1080 });
    assert.deepEqual(f!.times.map((t) => Math.round(t * 1000)), [40, 5040, 10_040]);
    // Not the sound beside them, nor the pictures around them, which can't be decoded on their own.
    assert.deepEqual(await pictures(f), [10, 11, 12]);
  }
});

test('Matroska: only what’s needed is read', async () => {
  // As far apart as in a real film: 1 MB of nothing after each cluster would be read by a careless reader.
  const { asked, read } = reading(matroska({ near: true }), 5_000_000);
  const f = await keyFrames(read);
  assert.ok(asked.length <= 2, `${asked.length} to open it`);
  await f!.frame(1);
  assert.ok(asked.every(([from, to]) => Number.isInteger(from) && Number.isInteger(to) && to - from <= 256 * 1024));
});

test('Matroska: blocks in groups, shorter ones, and pixels that aren’t square', async () => {
  assert.deepEqual(await pictures(await keyFrames(reading(matroska({ group: true })).read)), [10, 11, 12]);
  assert.deepEqual(await pictures(await keyFrames(reading(matroska({ group: true, near: true })).read)), [10, 11, 12]);

  const packed = (...how: Bytes[]) => [audio, video(el(0x6d80, el(0x6240, el(0x5034, how))))];
  const zlib = matroska({ tracks: packed(num(0x4254, 0)), pack: (x) => deflateSync(x) });
  assert.deepEqual(await pictures(await keyFrames(reading(zlib).read)), [10, 11, 12]);
  // The bytes they all begin with are left out: the first of each frame's here, which the last film has as 10.
  const f = await keyFrames(reading(matroska({ tracks: packed(num(0x4254, 3), el(0x4255, [7, 8])), pack: (x) => x.slice(2) })).read);
  assert.deepEqual([...(await f!.frame(2))!.slice(0, 4)], [7, 8, 12, 12]);

  const wide = await keyFrames(reading(matroska({ tracks: [video([], [num(0xb0, 1440), num(0xba, 1080), num(0x54b0, 16), num(0x54ba, 9)])] })).read);
  assert.deepEqual([wide!.shape, wide!.config.displayAspectWidth, wide!.config.displayAspectHeight], [{ width: 16, height: 9 }, 16, 9]);
});

test('Matroska: none from files that can’t give any', async () => {
  const locked = matroska({ tracks: [video(el(0x6d80, el(0x6240, num(0x5033, 1), el(0x5035, 0))))] });
  assert.equal(await keyFrames(reading(locked).read), undefined, 'it’s encrypted');
  const other = matroska({ tracks: [el(0xae, num(0xd7, 1), num(0x83, 1), el(0x86, 'V_MPEG2'), el(0xe0, num(0xb0, 720), num(0xba, 576)))] });
  assert.equal(await keyFrames(reading(other).read), undefined, 'a codec no browser has');
  const whole = matroska();
  const { asked, read } = reading(whole.slice(0, whole.length - 200), 5_000_000);
  assert.equal(await keyFrames(read), undefined, 'the index isn’t where it should be');
  assert.ok(asked.length <= 2);
  // Several frames in one block belong to sound; a picture in one isn't taken apart.
  assert.equal(await (await keyFrames(reading(matroska({ flags: 0x82 })).read))!.frame(0), undefined);
});

// ---------------------------------------------------------------- MP4

const FRAMES = 12;
/** 12 frames of 20 + n bytes in five chunks, of which 1, 5 and 9 can stand alone. */
function mp4({ last = false, long = false, all = false, more = [] as Bytes, matrix = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000], shifts = [] as Bytes, edits = [] as Bytes, kind = 'vide' } = {}) {
  const size = (n: number) => 20 + n;
  const chunks = [[1, 2, 3], [4, 5, 6], [7, 8], [9, 10], [11, 12]];
  const data = chunks.map((c) => c.flatMap((n) => [...frame(n, size(n))]));
  const gap = 1000; // the sound in between
  const made = (start: number) => {
    let at = start;
    const places = data.map((d) => ((at += d.length + gap), at - d.length - gap));
    const entry = box('avc1', new Uint8Array(24), u16(1440), u16(1080), new Uint8Array(50), box('avcC', AVC), more);
    return box(
      'moov',
      full('mvhd', 0, new Uint8Array(96)),
      box(
        'trak',
        full('tkhd', 0, new Uint8Array(36), matrix.map(u32), u32(0), u32(0)),
        edits,
        box(
          'mdia',
          full('mdhd', 0, u32(0), u32(0), u32(1000), u32(0), u32(0)),
          full('hdlr', 0, u32(0), kind, new Uint8Array(13)),
          box('minf', box('stbl', [
            full('stsd', 0, u32(1), entry),
            table('stts', [[4, 500], [8, 1000]]),
            shifts,
            all ? [] : table('stss', [[1], [5], [9]]),
            table('stsc', [[1, 3, 1], [3, 2, 1]]),
            full('stsz', 0, u32(0), u32(FRAMES), Array.from({ length: FRAMES }, (_, i) => u32(size(i + 1)))),
            long ? table('co64', places.map((p) => [p]), (n) => big(n, 8)) : table('stco', places.map((p) => [p])),
          ])),
        ),
      ),
    );
  };
  const start = box('ftyp', 'isom', u32(0));
  const film = box('mdat', data.flatMap((d) => [...d, ...new Uint8Array(gap)]));
  if (last) return flat([start, film, made(start.length + 8)]);
  return flat([start, made(start.length + made(0).length + 8), film]);
}

test('MP4: the frames that can stand alone, and when they show', async () => {
  for (const how of [{}, { last: true }, { long: true }]) {
    const f = await keyFrames(reading(mp4(how)).read);
    assert.equal(f?.config.codec, 'avc1.640028');
    // The first four are half a second long, the rest a whole one.
    assert.deepEqual(f!.times, [0, 2, 6]);
    for (const [n, is] of [1, 5, 9].entries()) assert.deepEqual([...(await f!.frame(n))!], Array(20 + is).fill(is));
    assert.deepEqual(f!.shape, { width: 1440, height: 1080 });
    assert.equal(turned(f), undefined);
  }
  assert.equal((await keyFrames(reading(mp4({ all: true })).read))!.times.length, FRAMES, 'without a list they all can');
});

test('MP4: pictures out of order, a film that begins later, stretched and turned ones', async () => {
  const shifts = full('ctts', 0, u32(2), [[4, 200], [8, 700]].flat().map(u32));
  assert.deepEqual((await keyFrames(reading(mp4({ shifts })).read))!.times, [0.2, 2.7, 6.7]);
  const edits = box('edts', full('elst', 0, u32(1), u32(10_000), u32(200), u32(0x10000)));
  assert.deepEqual((await keyFrames(reading(mp4({ shifts, edits })).read))!.times, [0, 2.5, 6.5]);
  const gap = box('edts', full('elst', 0, u32(1), u32(10_000), u32(-1), u32(0x10000)));
  assert.deepEqual((await keyFrames(reading(mp4({ edits: gap })).read))!.times, [0, 2, 6]);

  const wide = await keyFrames(reading(mp4({ more: box('pasp', u32(4), u32(3)) })).read);
  assert.deepEqual([wide!.shape, wide!.config.displayAspectWidth, wide!.config.displayAspectHeight], [{ width: 5760, height: 3240 }, 5760, 3240]);
  const upright = await keyFrames(reading(mp4({ matrix: [0, 0x10000, 0, -0x10000, 0, 0, 0, 0, 0x40000000] })).read);
  assert.deepEqual([upright!.shape, turned(upright)], [{ width: 1080, height: 1440 }, 90]);
});

/** Three parts of a few seconds each, of a picture and a sound, behind an index for each of the two (electron/pieces.ts). */
function parted({ offsets = true, sizes = true } = {}) {
  const entry = box('avc1', new Uint8Array(24), u16(1280), u16(720), new Uint8Array(50), box('avcC', AVC));
  const trak = (n: number, kind: string, scale: number, what: Bytes) =>
    box('trak', full('tkhd', 0, u32(0), u32(0), u32(n), new Uint8Array(24), [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].map(u32), u32(0), u32(0)),
      box('mdia', full('mdhd', 0, u32(0), u32(0), u32(scale), u32(0), u32(0)), full('hdlr', 0, u32(0), kind, new Uint8Array(13)),
        box('minf', box('stbl', full('stsd', 0, u32(1), what), full('stts', 0, u32(0)), full('stsc', 0, u32(0)), full('stsz', 0, u32(0), u32(0)), full('stco', 0, u32(0))))));
  const head = [
    ...box('ftyp', 'iso5', u32(0)),
    ...box('moov', full('mvhd', 0, new Uint8Array(96)), trak(1, 'vide', 1000, entry), trak(2, 'soun', 48_000, box('mp4a', new Uint8Array(28))),
      box('mvex', full('trex', 0, u32(2), u32(1), u32(0), u32(7), u32(0)), full('trex', 0, u32(1), u32(1), u32(0), u32(300), u32(0)))),
  ];
  const parts = [0, 1, 2].map((n) => {
    const sound = frame(90, 50);
    const flagged = (type: string, flags: number, ...body: Bytes[]) => box(type, u32(flags), body);
    const moof = (size: number) =>
      box('moof', full('mfhd', 0, u32(n)),
        box('traf', flagged('tfhd', 0x20000, u32(2)), flagged('trun', 0x1, u32(1), u32(size + 8))),
        box('traf', flagged('tfhd', offsets ? 0x20000 : 0x20018, u32(1), offsets ? [] : [u32(40), u32(300)]),
          flagged('trun', sizes ? 0x305 : 0x5, u32(2), u32(size + 8 + sound.length), u32(0), sizes ? [u32(40), u32(300), u32(40), u32(20)] : [])));
    return [...moof(moof(0).length), ...box('mdat', sound, frame(10 + n, 300), frame(70, 20))];
  });
  const ends = [0, 6, 12, 14.5];
  const times = (n: number) => new Map([1000, 48_000].map((scale, k) => [k + 1, { from: ends[n] * scale, to: ends[n + 1] * scale }]));
  const index = indexOfParts([{ id: 1, scale: 1000 }, { id: 2, scale: 48_000 }], 3, parts.map((p, n) => ({ size: p.length, times: times(n) })));
  return [...head, ...index, ...parts.flat()];
}

test('MP4 in parts: each begins with a key frame, and the index says where', async () => {
  for (const how of [{}, { sizes: false }, { offsets: false, sizes: false }]) {
    const { asked, read } = reading(parted(how), 5_000_000);
    const f = await keyFrames(read);
    assert.equal(f?.config.codec, 'avc1.640028');
    assert.deepEqual([f!.shape, f!.times], [{ width: 1280, height: 720 }, [0, 6, 12]]);
    assert.ok(asked.length <= 2, `${asked.length} to open it`);
    assert.deepEqual(await pictures(f), [10, 11, 12]);
  }
});

test('no key frames from other files', async () => {
  assert.equal(await keyFrames(reading(mp4({ kind: 'soun' })).read), undefined, 'only sound');
  assert.equal(await keyFrames(reading(flat([box('ftyp', 'isom', u32(0)), box('moov', full('mvhd', 0)), box('moof', u32(0))])).read), undefined, 'in fragments');
  const { asked, read } = reading(Array.from({ length: 188 * 40 }, (_, i) => (i % 188 ? 0 : 0x47)), 5_000_000);
  assert.equal(await keyFrames(read), undefined, 'a recording off the air');
  assert.equal(asked.length, 1);
  assert.equal(await keyFrames(reading([]).read), undefined);
  assert.equal(await keyFrames(reading(flat('<!DOCTYPE html><html></html>')).read), undefined);
});

test('what a player needs first is the index and the key frame it begins from', async () => {
  const film = matroska({ near: true });
  const { asked, read } = reading(film, 5_000_000);
  const about = await keyFrames(read);
  await readStart({ ...about!, fromStart: false }, read, 7.5, 1_000_000);
  // (The second cluster's key frame says 11.)
  const place = film.findIndex((_, i) => film.slice(i, i + 300).every((x) => x === 11));
  assert.ok(asked.length <= 4, `${asked.length} parts`);
  assert.ok(asked.at(-1)![0] <= place && asked.at(-1)![1] >= place + 300, `${asked.at(-1)} has ${place}`);
  // A browser goes through the first pictures as well when they're H.264.
  await readStart(about!, read, 7.5, 1_000_000);
  assert.deepEqual(asked.at(-1), [0, 2_500_000]);
});

// ---------------------------------------------------------------- the pictures made of them

test('a moment is shown by the last key frame up to it', () => {
  const times = [0.04, 5, 10, 12.5];
  assert.deepEqual([0, 0.04, 4.9, 5, 11, 12.5, 900].map((t) => lastBefore(times, t)), [0, 0, 0, 1, 2, 3, 3]);
  assert.equal(lastBefore([3], 1), 0);
});

test('a picture over the timeline is as wide as there’s room, and an upright one no taller', () => {
  assert.deepEqual(roomFor({ width: 1920, height: 1080 }), { width: 200, height: 113 });
  assert.deepEqual(roomFor({ width: 320, height: 134 }), { width: 200, height: 84 });
  assert.deepEqual(roomFor({ width: 640, height: 480 }), { width: 200, height: 150 });
  assert.deepEqual(roomFor({ width: 1080, height: 1920 }), { width: 84, height: 150 });
});

test('a place that isn’t loaded is gone to by the key frame before it', () => {
  const times = [0, 10.385, 20.771, 60];
  const goes = (t: number, from?: number) => Math.round(quickly(times, t, from) * 1000) / 1000;
  assert.equal(goes(30), 20.772, 'a hair after it');
  assert.equal(quickly(times, 20.771), 20.771);
  assert.equal(quickly(times, 40), 40, 'too far back');
  assert.equal(quickly(times, 19, 15), 19, 'never back from where it is when going on');
  assert.equal(goes(30, 15), 20.772);
  assert.equal(goes(15, 30), 10.386, 'and back is back');
  assert.equal(quickly([5], 3), 3, 'none before it');
  assert.equal(quickly([], 3), 3);
  assert.equal(quickly(undefined, 3), 3);
});

test('how many frames are decoded before one that’s shown earlier', () => {
  // What x265 wrote for films without such frames, and with two of them, in a record of its own as a file has it.
  const setup = (sps: string) => {
    const s = Uint8Array.from(sps.match(/../g)!, (x) => parseInt(x, 16));
    const other = [0xa0, 0, 1, 0, 2, 0x40, 1];
    return new Uint8Array([1, ...new Array(21).fill(0), 2, ...other, 0xa1, 0, 1, s.length >> 8, s.length & 255, ...s]);
  };
  const none = '42010102200000030090000003000003003fa00502016936592a4932bc05a02000000300200000030301';
  const two = '42010102200000030090000003000003003fa00502016936595964932bc05a020000030002000003003010';
  assert.deepEqual([lateOf('hevc', setup(none)), lateOf('hevc', setup(two))], [0, 2]);
  // What can't be read, and what doesn't say, could have the most there are.
  assert.deepEqual([lateOf('hevc', setup(two.slice(0, 40))), lateOf('hevc', new Uint8Array(4)), lateOf('avc', new Uint8Array(40)), lateOf('av1', new Uint8Array())], [16, 16, 16, 0]);
});
