import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { assFile, LinesNear, subtitlesIn, type Line, type SubtitleTrack } from '../src/filmsubs';
import { NoParts } from '../src/parts';
import { parseAssText } from '../src/web/vtt';
import { box, bytes, el, film, flat, full, num, reading, SAID, table, u16, u32, type Bytes, type Said } from './support/films';

const said = (lines: Line[]): Said[] => lines.map((l) => ({ at: Math.round(l.start * 1000), lasts: Math.round((l.end - l.start) * 1000), text: l.said }));
async function all(t: SubtitleTrack | undefined) {
  const lines: Line[] = [];
  for (let n = 0, to = 0; n < t!.starts.length; n = to) lines.push(...(await t!.lines(n, (to = t!.along(n)))));
  return said(lines);
}

// ---------------------------------------------------------------- Matroska

test('Matroska: what’s said, from the lines’ places in the index', async () => {
  // In groups or alone, in clusters whose heads are long or short.
  for (const how of [{}, { single: true }, { small: true }, { small: true, single: true }]) {
    const { read } = reading(film(SAID, how));
    assert.deepEqual(await all((await subtitlesIn(read))?.track(2, 'subrip')), SAID, JSON.stringify(how));
  }
});

test('Matroska: only the lines are read, not the film', async () => {
  const { asked, read } = reading(film());
  const t = (await subtitlesIn(read))!.track(2, 'subrip')!;
  assert.ok(asked.length <= 2, `${asked.length} to open it`);
  const before = asked.length;
  assert.equal(t.along(0), 1, 'the next one is too far away to come along');
  await t.lines(0, 1);
  assert.equal(asked.length, before + 1);
  assert.ok(asked.at(-1)![1] - asked.at(-1)![0] <= 1024);

  const close = reading(film(SAID, { small: true }));
  const c = (await subtitlesIn(close.read))!.track(2, 'subrip')!;
  assert.equal(c.along(0), 4, 'they lie close together');
});

test('Matroska: when a line ends, by the index or by the line itself', async () => {
  const known = (await subtitlesIn(reading(film()).read))!.track(2, 'subrip')!;
  assert.deepEqual(known.ends.map((t) => Math.round(t! * 1000)), [2500, 4500, 62_000, 64_200]);
  const { read } = reading(film(SAID, { ends: false }));
  const t = (await subtitlesIn(read))!.track(2, 'subrip')!;
  assert.deepEqual([t.starts.length, t.ends[0]], [4, undefined]);
  assert.deepEqual(await all(t), SAID);
  // Neither says it.
  const alone = (await subtitlesIn(reading(film(SAID, { ends: false, single: true })).read))!.track(2, 'subrip')!;
  assert.deepEqual((await all(alone)).map((x) => x.lasts), [5000, 5000, 5000, 5000]);
});

test('Matroska: lines that were packed to be stored', async () => {
  const packed = (...how: Bytes[]) => el(0x6d80, el(0x6240, el(0x5034, how)));
  const zlib = film(SAID, { about: packed(num(0x4254, 0)), pack: (x) => deflateSync(x) });
  assert.deepEqual(await all((await subtitlesIn(reading(zlib).read))?.track(2, 'subrip')), SAID);
  const locked = film(SAID, { about: el(0x6d80, el(0x6240, num(0x5033, 1), el(0x5035, 0))) });
  assert.equal((await subtitlesIn(reading(locked).read))?.track(2, 'subrip'), undefined, 'encrypted');
});

const STYLES = '[Script Info]\nPlayResY: 720\n\n[V4+ Styles]\nFormat: Name, Fontsize, Alignment\nStyle: Default,40,2\nStyle: Sign,40,8\n';
const ASS: Said[] = [
  { at: 1000, lasts: 1500, text: '0,0,Default,,0,0,0,,{\\i1}Good{\\i0} evening, all.' },
  { at: 2500, lasts: 2000, text: '2,1,Sign,,0,0,0,,Open' },
];

test('Matroska: styled lines, with the head of their file', async () => {
  const heads = [STYLES, `${STYLES}\n[Events]\n`, `${STYLES}\r\n[Events]\r\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\r\n\0`];
  for (const head of heads) {
    const t = (await subtitlesIn(reading(film(ASS, { codec: 'S_TEXT/ASS', about: el(0x63a2, head) })).read))!.track(2, 'ass')!;
    assert.equal(t.kind, 'ass');
    assert.equal(t.head.match(/^Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text$/gm)?.length ?? t.head.match(/Format: Layer/g)?.length, 1);
    const lines = await t.lines(0, 2);
    assert.deepEqual(said(lines), ASS);
    // As a file of its own, whose words can be shown.
    const file = assFile(t.head, lines);
    assert.ok(file.endsWith('Dialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,{\\i1}Good{\\i0} evening, all.\nDialogue: 1,0:00:02.50,0:00:04.50,Sign,,0,0,0,,Open'), file);
    assert.deepEqual(parseAssText(file).map((c) => [c.start, c.end, c.at, c.lines[0]!.map((x) => x.text).join('')]), [
      [1, 2.5, undefined, 'Good evening, all.'],
      [2.5, 4.5, 'top', 'Open'],
    ]);
  }
});

test('Matroska: none where the index or the track can’t give them', async () => {
  const from = async (file: number[], index = 2, codec = 'subrip') => (await subtitlesIn(reading(file).read))?.track(index, codec);
  assert.equal(await from(film(SAID, { near: false })), undefined, 'no places in the clusters');
  assert.equal(await from(film(SAID, { codec: 'S_HDMV/PGS' }), 2, 'pgssub'), undefined, 'pictures');
  assert.equal(await from(film(), 1), undefined, 'that’s the sound');
  assert.equal(await from(film(), 7), undefined, 'no such stream');
  assert.equal(await from(film(), 2, 'ass'), undefined, 'the server means another file');
  assert.equal(await subtitlesIn(reading(flat('<!DOCTYPE html><html></html>')).read), undefined);
  // An index that isn't about this file finds nothing where it says.
  const wrong = (await from(film(SAID, { off: 20 })))!;
  assert.deepEqual(await wrong.lines(0, 1), []);
});

test('Matroska: whether the index has all of them', async () => {
  const complete = async (tags?: number) => (await subtitlesIn(reading(film(SAID, { tags })).read))!.track(2, 'subrip')!.complete();
  assert.equal(await complete(), true, 'nobody says');
  assert.equal(await complete(4), true);
  assert.equal(await complete(5), false);
});

// ---------------------------------------------------------------- MP4

const words = (text: Uint8Array | string, ...more: Bytes[]) => {
  const b = typeof text === 'string' ? bytes(text) : text;
  return flat([u16(b.length), b, more]);
};
const styled = (...runs: [from: number, to: number, face: number][]) => box('styl', u16(runs.length), runs.map(([from, to, face]) => [u16(from), u16(to), u16(1), face, 20, 255, 255, 255, 255]));

/** Subtitles in an MP4, each a second long, in one chunk. */
function mp4(samples: number[][], codec = 'tx3g') {
  const start = box('ftyp', 'isom', u32(0));
  const data = box('mdat', samples);
  const trak = (kind: string, name: string) =>
    box('trak', box('mdia',
      full('mdhd', 0, u32(0), u32(0), u32(1000), u32(0), u32(0)),
      full('hdlr', 0, u32(0), kind, new Uint8Array(13)),
      box('minf', box('stbl',
        full('stsd', 0, u32(1), box(name, new Uint8Array(30))),
        table('stts', [[samples.length, 1000]]),
        table('stsc', [[1, samples.length, 1]]),
        full('stsz', 0, u32(0), u32(samples.length), samples.map((s) => u32(s.length))),
        table('stco', [[start.length + 8]]),
      )),
    ));
  return flat([start, data, box('moov', trak('vide', 'avc1'), trak('sbtl', codec))]);
}

test('MP4: timed text, its silences and its styles', async () => {
  const bom = new Uint8Array([0xfe, 0xff, 0x66, 0x5a]);
  const { read } = reading(mp4([words('Hello'), words(''), words('Tom & 晚上 <b>', styled([0, 3, 2], [6, 8, 5])), words(bom)]));
  const film = (await subtitlesIn(read))!;
  assert.equal(film.track(1, 'subrip'), undefined);
  assert.equal(film.track(0, 'mov_text'), undefined, 'that’s the picture');
  const t = film.track(1, 'mov_text')!;
  assert.deepEqual(await all(t), [
    { at: 0, lasts: 1000, text: 'Hello' },
    { at: 2000, lasts: 1000, text: '<i>Tom</i> &amp; <u><b>晚上</b></u> &lt;b>' },
    { at: 3000, lasts: 1000, text: '晚' },
  ]);
  assert.equal((await subtitlesIn(reading(mp4([words('Hello')], 'c608')).read))!.track(1, 'mov_text'), undefined, 'captions of another kind');
});

// ---------------------------------------------------------------- at hand

/** A track with a line every ten seconds, each on for two, whose fetches are answered by hand. */
function talk(n = 100, ends = true) {
  const asked: { from: number; to: number; answer: (lines?: Line[]) => Promise<void>; fail: (e?: Error) => Promise<void> }[] = [];
  const settled = () => new Promise<void>((r) => setImmediate(r));
  const starts = Array.from({ length: n }, (_, i) => i * 10);
  const line = (i: number) => ({ start: i * 10, end: i * 10 + 2, said: `${i}` });
  const track: SubtitleTrack = {
    kind: 'words',
    head: '',
    starts,
    ends: starts.map((t) => (ends ? t + 2 : undefined)),
    along: (i) => i + 1,
    complete: async () => true,
    lines: (from, to) =>
      new Promise((resolve, reject) =>
        asked.push({
          from,
          to,
          answer: (lines = Array.from({ length: to - from }, (_, i) => line(from + i))) => (resolve(lines), settled()),
          fail: (e = new Error('away')) => (reject(e), settled()),
        }),
      ),
  };
  const got: number[] = [];
  const state = { gone: false };
  const near = new LinesNear(track, (lines) => got.push(...lines.map((l) => l.start / 10)), () => (state.gone = true));
  return { asked, got, near, state, track };
}

test('the lines around the video come first, a few at once, and then the next minutes one by one', async () => {
  const { asked, got, near } = talk();
  near.at(101); // the eleventh is on
  assert.deepEqual(asked.map((x) => x.from), [10, 11, 12]);
  for (let i = 0; i < 4; i++) await asked[i]!.answer();
  assert.deepEqual(asked.map((x) => x.from), [10, 11, 12, 13, 14, 15, 16]);
  for (let i = 4; i < 7; i++) await asked[i]!.answer();
  // The rest is more than a minute away.
  assert.deepEqual(asked.map((x) => x.from).slice(7), [17]);
  for (let i = 7; i < asked.length; i++) await asked[i]!.answer();
  assert.deepEqual([got.length, Math.max(...got)], [31, 40], 'five minutes of them');
  assert.ok(near.idle);
  // Enough for now, and then more again.
  near.at(229);
  assert.equal(asked.length, 31);
  near.at(231);
  assert.equal(asked.length, 32);
});

test('after a jump the lines there come at once, and none twice', async () => {
  const { asked, near } = talk();
  near.at(0);
  near.at(700);
  await asked[0]!.answer();
  assert.deepEqual(asked.map((x) => x.from), [0, 1, 2, 70]);
  near.at(0);
  for (let i = 1; i < asked.length; i++) await asked[i]!.answer();
  assert.equal(new Set(asked.map((x) => x.from)).size, asked.length);
});

test('a line whose end nobody knows may still be on', () => {
  const { asked, near } = talk(100, false);
  near.at(100);
  assert.equal(asked[0]!.from, 8);
});

test('a connection that’s lost for a while, and one that was never there', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lost = talk();
  lost.near.at(0);
  await lost.asked[0]!.answer();
  for (const i of [1, 2, 3]) await lost.asked[i]!.fail();
  assert.equal(lost.asked.length, 4);
  assert.ok(!lost.near.idle, 'it waits');
  t.mock.timers.tick(1000);
  assert.deepEqual(lost.asked.slice(4).map((x) => x.from), [1, 2, 3]);
  assert.equal(lost.state.gone, false);

  const never = talk();
  never.near.at(0);
  for (let i = 0; i < 3; i++) await never.asked[i]!.fail();
  assert.equal(never.state.gone, true);
  t.mock.timers.tick(60_000);
  assert.equal(never.asked.length, 3);
});

test('a file that can’t be read in parts, or an index about another one', async () => {
  const whole = talk();
  whole.near.at(0);
  await whole.asked[0]!.answer();
  await whole.asked[1]!.fail(new NoParts());
  assert.equal(whole.state.gone, true);
  const wrong = talk();
  wrong.near.at(0);
  for (let i = 0; i < 3; i++) await wrong.asked[i]!.answer([]);
  assert.deepEqual([wrong.state.gone, wrong.got], [true, []]);
  const closed = talk();
  closed.near.at(0);
  closed.near.close();
  await closed.asked[0]!.answer();
  assert.deepEqual([closed.got, closed.asked.length], [[], 3]);
});
