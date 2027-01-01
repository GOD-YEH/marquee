// A smaller copy from its pieces: the file they make, and fetching them. Android is held to the same examples (PiecesTest.kt).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { PieceFetch } from '../electron/pieceFetch';
import { contentOf, indexOf, readBegun, readHead, readList } from '../electron/pieces';
import examples from './examples/pieces.json';
import { serve, until, type Answer } from './support/server';

const { seconds, sizes } = examples;
const [head, begun, whole, short] = [examples.head, examples.begun, examples.whole, examples.short].map((x) => Buffer.from(x, 'hex'));
const pieces = examples.pieces.map((x) => Buffer.from(x, 'hex'));
const content = pieces.map((p) => Buffer.concat(contentOf(p)));

test('reads what a file holds, and the list of its pieces', () => {
  const { tracks, packed } = readHead(head)!;
  assert.deepEqual(tracks, examples.tracks);
  assert.notEqual(readHead(Buffer.from(examples.head.replace('61766331', '68766331'), 'hex'))!.packed, packed, 'another kind of picture');
  assert.equal(readHead(pieces[0]), undefined);
  assert.equal(readHead(head.subarray(0, 60)), undefined);

  assert.deepEqual(readList(examples.list, 'http://server/videos/film/main.m3u8?key=1'), {
    head: 'http://server/videos/film/hls1/main/-1.mp4?a=b&runtimeTicks=0',
    urls: [0, 1, 2].map((n) => `http://server/videos/film/hls1/main/${n}.mp4?a=b`),
    seconds,
  });
  assert.deepEqual(readList('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nmain.m3u8?key=1\n', 'http://server/videos/film/master.m3u8'), { list: 'http://server/videos/film/main.m3u8?key=1' });
  for (const odd of ['', '<html>', examples.list.replace(/#EXT-X-MAP.*\n/, ''), '#EXT-X-STREAM-INF:BANDWIDTH=1\n']) assert.equal(readList(odd, 'http://server/'), undefined);
});

test('puts the pieces into one file, with an index for its picture and its sound', () => {
  const { tracks } = readHead(head)!;
  assert.deepEqual(content.map((c) => c.length), sizes);
  assert.ok(Buffer.concat([head, indexOf(tracks, seconds, sizes, true), ...content]).equals(whole));
  assert.ok(Buffer.concat([head, indexOf(tracks, seconds, sizes.slice(0, 2), true), ...content.slice(0, 2)]).equals(short), 'one that ended early');
  assert.ok(Buffer.concat([head, indexOf(tracks, seconds, sizes.slice(0, 1), false), content[0]]).equals(begun));
  assert.deepEqual(contentOf(Buffer.from('<html>no</html>')), []);
});

test('the file itself says what’s here of it', () => {
  const is = readBegun(begun, begun.length)!;
  assert.deepEqual([is.sizes, is.count, Math.round(is.seconds * 1000)], [[sizes[0]], 3, 14512]);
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
  assert.deepEqual([told[0][1], told[2][1]], [Math.round((begun.length * 14.512) / 6.006), whole.length]);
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
  assert.deepEqual(asked(), ['-1.mp4', '0.mp4', '1.mp4', '-1.mp4', '1.mp4', '-1.mp4', '1.mp4', '2.mp4']);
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
  it.list = examples.list.replaceAll('6.006000', '60.060000');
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
