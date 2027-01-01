// A smaller copy from its pieces: the file they make, and fetching them. Android is held to the same examples (PiecesTest.kt).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { PieceFetch } from '../electron/pieceFetch';
import { afterLast, clockOf, contentOf, indexOf, readBegun, readHead, readList, recordOf, timesOf } from '../electron/pieces';
import examples from './examples/pieces.json';
import { serve, until, type Answer } from './support/server';

const { seconds, sizes } = examples;
const [head, begun, whole, short] = [examples.head, examples.begun, examples.whole, examples.short].map((x) => Buffer.from(x, 'hex'));
const pieces = examples.pieces.map((x) => Buffer.from(x, 'hex'));
const content = pieces.map(contentOf);
const put = content.map((c) => ({ size: c.length, times: timesOf(c) }));

test('reads what a file holds, and the list of its pieces', () => {
  const { tracks, packed } = readHead(head)!;
  assert.deepEqual(tracks, examples.tracks);
  assert.notEqual(readHead(Buffer.from(examples.head.replace('61766331', '68766331'), 'hex'))!.packed, packed, 'another kind of picture');
  assert.equal(readHead(pieces[0]), undefined);
  assert.equal(readHead(head.subarray(0, 60)), undefined);

  assert.deepEqual(readList(examples.list, 'http://server/videos/film/main.m3u8?key=1'), {
    head: 'http://server/videos/film/hls1/main/-1.mp4?a=b&runtimeTicks=0',
    urls: [0, 1, 2].map((n) => `http://server/videos/film/hls1/main/${n}.mp4?a=b&runtimeTicks=${n * 3e7}`),
    seconds,
  });
  assert.deepEqual(readList('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nmain.m3u8?key=1\n', 'http://server/videos/film/master.m3u8'), { list: 'http://server/videos/film/main.m3u8?key=1' });
  assert.equal(afterLast('http://server/hls1/main/2.mp4?a=b&runtimeTicks=60000000', 2, 8.5), 'http://server/hls1/main/4.mp4?a=b&runtimeTicks=85000000');
  assert.equal(afterLast('http://server/piece.mp4', 1, 8.5), undefined);
  for (const odd of ['', '<html>', examples.list.replace(/#EXT-X-MAP.*\n/, ''), '#EXT-X-STREAM-INF:BANDWIDTH=1\n']) assert.equal(readList(odd, 'http://server/'), undefined);
});

test('puts the pieces into one file, with an index for its picture and its sound', () => {
  const { tracks } = readHead(head)!;
  assert.deepEqual(content.map((c) => c.length), sizes);
  assert.ok(Buffer.concat([head, indexOf(tracks, 3, put), ...content]).equals(whole));
  assert.ok(Buffer.concat([head, indexOf(tracks, 3, put.slice(0, 2)), ...content.slice(0, 2)]).equals(short), 'one that ended early');
  assert.ok(Buffer.concat([head, recordOf(tracks, seconds, sizes.slice(0, 1)), content[0]]).equals(begun));
  assert.equal(contentOf(Buffer.from('<html>no</html>')).length, 0);
});

test('reads when a piece begins and ends, and how far that is from the film', () => {
  assert.deepEqual([...timesOf(content[1])], [[1, { from: 48_000, to: 96_000 }], [2, { from: 156_000, to: 300_000 }]]);
  assert.deepEqual([...timesOf(head)], []);
  const clocks = [head, ...examples.breaks.map((b) => Buffer.from(b.again, 'hex'))].map((h) => [...clockOf(h).values()]);
  assert.deepEqual(clocks, [[-8000, -12_000], [24_000, 84_000], [-8000, 0], [-8000, 0]]);
  assert.equal(clockOf(Buffer.from('<html>')).size, 0);
});

test('the file itself says what’s here of it', () => {
  const is = readBegun(begun, begun.length)!;
  assert.deepEqual([is.sizes, is.count, Math.round(is.seconds * 1000)], [[sizes[0]], 3, 8500]);
  assert.ok(Buffer.from(is.head).equals(head));
  assert.deepEqual(readBegun(begun, begun.length - 1)!.sizes, [], 'the last of it never reached the disk');
  assert.equal(readBegun(whole, whole.length), undefined, 'it’s whole already');
  for (const odd of [head, Buffer.alloc(0), Buffer.alloc(5000), begun.subarray(0, head.length + 40)]) assert.equal(readBegun(odd, odd.length), undefined);
});

// ---------- Fetching ----------

async function setUp(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-pieces-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const it = { head, pieces: [...pieces], list: examples.list, odd: {} as Record<string, Answer> };
  const s = await serve(t, (q, res) => {
    const name = q.path.split('?')[0].split('/').pop()!;
    if (it.odd[name]) return it.odd[name](q, res);
    if (name === 'master.m3u8') return void res.end('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nmain.m3u8?key=1\n');
    if (name === 'main.m3u8') return void res.end(it.list);
    if (name === '-1.mp4') return void res.end(it.head);
    const piece = it.pieces[parseInt(name, 10)];
    res.writeHead(piece ? 200 : 404).end(piece);
  });
  const target = path.join(dir, 'Low Tide', 'Low Tide.mp4');
  const told: [number, number][] = [];
  const released: unknown[] = [];
  const make = (o: Partial<ConstructorParameters<typeof PieceFetch>[0]> = {}) =>
    new PieceFetch({
      ask: async () => ({ url: `${s.url}/videos/film/master.m3u8?key=1`, session: 'one' }),
      release: (c) => void released.push(c.session),
      headers: { Authorization: 'me' },
      target,
      room: async () => 1e12,
      onBytes: (...x) => void told.push(x),
      ...o,
    });
  const asked = () => s.asked.map((q) => q.path.split('?')[0].split('/').pop()).filter((n) => n!.endsWith('.mp4'));
  const say = (status: number): Answer => (_, res) => void res.writeHead(status).end();
  return { it, s, target, told, released, make, asked, say, here: () => fs.readFileSync(target), part: () => fs.readFileSync(`${target}.part`) };
}

test('fetches all of them, and says how large it will be', async (t) => {
  const { make, here, told, released, s, target } = await setUp(t);
  assert.deepEqual(await make().run(), { kind: 'done', size: whole.length });
  assert.ok(here().equals(whole));
  assert.equal(fs.existsSync(`${target}.part`), false);
  assert.deepEqual(told.map(([bytes]) => bytes), [begun.length, begun.length + sizes[1], whole.length]);
  assert.deepEqual([told[0][1], told[2][1]], [Math.round((begun.length * 8.5) / 3), whole.length]);
  assert.deepEqual(released, ['one'], 'the server can stop');
  assert.ok(s.asked.every((q) => q.headers.authorization === 'me'));
});

test('goes on from the piece it stopped at', async (t) => {
  const { it, make, here, part, asked, say } = await setUp(t);
  it.odd['1.mp4'] = (_, res) => res.destroy();
  assert.deepEqual(await make().run(), { kind: 'dropped', moved: true, status: 0 });
  assert.ok(part().equals(begun));
  it.odd['1.mp4'] = say(503);
  assert.deepEqual(await make().run(), { kind: 'dropped', moved: false, status: 503 });
  it.odd = {};
  assert.equal((await make().run()).kind, 'done');
  assert.ok(here().equals(whole));
  assert.deepEqual(asked(), ['-1.mp4', '0.mp4', '1.mp4', '-1.mp4', '1.mp4', '-1.mp4', '1.mp4', '-1.mp4', '2.mp4']);
});

for (const b of examples.breaks)
  test(`begins anew after a break. ${b.what}`, async (t) => {
    const { it, make, here, asked, say } = await setUp(t);
    it.head = Buffer.from(b.head, 'hex');
    it.pieces = b.had.map((x) => Buffer.from(x, 'hex'));
    b.seconds.forEach((s, i) => (it.list = it.list.replace(`${seconds[i].toFixed(6)}, nodesc\nhls1/main/${i}`, `${s.toFixed(6)}, nodesc\nhls1/main/${i}`)));
    it.odd['2.mp4'] = say(503);
    assert.equal((await make().run()).kind, 'dropped');
    // The list says three pieces. What the server makes from the earlier picture on can be more.
    it.odd = {};
    it.pieces.push(...b.more.map((x) => Buffer.from(x, 'hex')));
    const first = it.head;
    let heads = 0;
    it.odd['-1.mp4'] = (_, res) => void res.end(heads++ ? Buffer.from(b.again, 'hex') : first);
    assert.equal((await make().run()).kind, 'done');
    assert.ok(here().equals(Buffer.from(b.file, 'hex')));
    assert.deepEqual(asked().slice(4), ['-1.mp4', '2.mp4', '-1.mp4', ...b.more.slice(1).map((_, i) => `${i + 3}.mp4`)]);
  });

test('a server that begins anew by itself, in the middle', async (t) => {
  const [b] = examples.breaks;
  const { it, make, here } = await setUp(t);
  it.pieces = [...b.had, ...b.more].map((x) => Buffer.from(x, 'hex'));
  let heads = 0;
  it.odd['-1.mp4'] = (_, res) => void res.end(Buffer.from(heads++ ? b.again : b.head, 'hex'));
  assert.equal((await make().run()).kind, 'done');
  assert.ok(here().equals(Buffer.from(b.file, 'hex')));
});

test('starts over when the server makes it differently by now', async (t) => {
  const { it, make, here, asked } = await setUp(t);
  it.odd['1.mp4'] = (_, res) => res.destroy();
  await make().run();
  it.odd = {};
  it.head = Buffer.from(examples.head.replace('61766331', '68766331'), 'hex');
  assert.equal((await make().run()).kind, 'done');
  assert.ok(here().equals(Buffer.from(examples.whole.replace('61766331', '68766331'), 'hex')));
  assert.deepEqual(asked().slice(3), ['-1.mp4', '0.mp4', '1.mp4', '2.mp4']);
});

test('a film that’s over a little before it should be', async (t) => {
  const { it, make, here } = await setUp(t);
  it.pieces.pop();
  assert.equal((await make().run()).kind, 'done');
  assert.ok(here().equals(short));
});

test('one that stops in the middle isn’t over', async (t) => {
  const { it, make, say } = await setUp(t);
  it.list = examples.list.replaceAll('3.000000', '60.000000');
  it.odd['1.mp4'] = say(404);
  assert.deepEqual(await make().run(), { kind: 'dropped', moved: true, status: 500 });
  it.odd['1.mp4'] = (_, res) => void res.end('<html>');
  assert.deepEqual(await make().run(), { kind: 'dropped', moved: false, status: 500 });
  it.odd['1.mp4'] = say(401);
  assert.deepEqual(await make().run(), { kind: 'failed', why: 'server', status: 401 });
});

test('stops when it’s told to, and when there’s no room', async (t) => {
  const { it, make, part, released } = await setUp(t);
  it.odd['1.mp4'] = () => undefined; // never answers
  const f = make();
  const over = f.run();
  await until(() => fs.existsSync(`${f['o'].target}.part`) && part().equals(begun));
  f.cancel();
  assert.deepEqual(await over, { kind: 'cancelled' });
  assert.deepEqual(released, ['one']);
  it.odd = {};
  assert.deepEqual(await make({ room: async () => 10 }).run(), { kind: 'failed', why: 'space' });
});

test('says so when the server doesn’t make one', async (t) => {
  const { it, make } = await setUp(t);
  assert.deepEqual(await make({ ask: async () => undefined }).run(), { kind: 'failed', why: 'copy' });
  it.list = '#EXTM3U\n#EXTINF:6,\n0.ts\n';
  assert.deepEqual(await make().run(), { kind: 'failed', why: 'copy' });
  const refuses = async () => {
    throw Object.assign(new Error('no'), { status: 403 });
  };
  assert.deepEqual(await make({ ask: refuses }).run(), { kind: 'failed', why: 'server', status: 403 });
});
