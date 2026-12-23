// The same rules as Android's (core, FetchTest.kt).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { cutLooseEnd, FileFetch, partSize, patiently, retryAfter, sizeOf, Speed } from '../electron/fileFetch';
import { saveFile } from '../electron/saveFile';
import { serve, type Answer } from './support/server';

const film = randomBytes(400_000);
const other = randomBytes(400_000);

/** Sends `bytes` the way a server with ranges does; `until` cuts the connection there. */
const send =
  (bytes: Buffer, tag = '"one"', until = Infinity): Answer =>
  (q, res) => {
    const from = q.headers['if-range'] && q.headers['if-range'] !== tag ? 0 : Number(/^bytes=(\d+)-/.exec(q.headers.range ?? '')?.[1] ?? 0);
    if (from && from >= bytes.length) return void res.writeHead(416, { 'Content-Range': `bytes */${bytes.length}` }).end();
    const head = { ETag: tag, 'Content-Length': bytes.length - from };
    if (from) res.writeHead(206, { ...head, 'Content-Range': `bytes ${from}-${bytes.length - 1}/${bytes.length}` });
    else res.writeHead(200, head);
    if (until >= bytes.length) return void res.end(bytes.subarray(from));
    res.write(bytes.subarray(from, until), () => setTimeout(() => res.destroy(), 30));
  };

async function setUp(t: TestContext, answer: Answer) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-fetch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const s = await serve(t, answer);
  const target = path.join(dir, 'Low Tide', 'Low Tide.mkv');
  const got: { stamp?: string; size?: number } = {};
  const make = (o: Partial<ConstructorParameters<typeof FileFetch>[0]> = {}) =>
    new FileFetch({
      url: `${s.url}/film`,
      headers: { Authorization: 'me' },
      target,
      stamp: got.stamp,
      size: got.size,
      room: async () => 1e12,
      onAnswer: (total, stamp) => Object.assign(got, { size: total, stamp }),
      onBytes: () => {},
      ...o,
    });
  const part = (bytes: Buffer) => {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(`${target}.part`, bytes);
  };
  return { s, target, got, make, part, here: () => fs.readFileSync(target) };
}

test('fetches a whole file', async (t) => {
  const { s, got, make, here, target } = await setUp(t, send(film));
  assert.deepEqual(await make().run(), { kind: 'done', size: film.length });
  assert.ok(here().equals(film));
  assert.equal(await partSize(target), 0);
  assert.deepEqual(got, { size: film.length, stamp: '"one"' });
  assert.equal(s.asked[0].headers.authorization, 'me');
  assert.equal(s.asked[0].headers['accept-encoding'], 'identity', 'one that’s packed on the way can’t be gone on with');
  assert.equal(s.asked[0].headers.range, undefined);
});

test('goes on from where it was cut off', async (t) => {
  const { s, make, here, target } = await setUp(t, send(film, '"one"', 150_000));
  assert.deepEqual(await make().run(), { kind: 'dropped', moved: true, status: 0 });
  const have = await partSize(target);
  assert.ok(have > 0 && have < film.length);
  s.answer = send(film);
  assert.equal((await make().run()).kind, 'done');
  assert.equal(s.asked[1].headers.range, `bytes=${have}-`);
  assert.equal(s.asked[1].headers['if-range'], '"one"');
  assert.ok(here().equals(film));
});

test('two files never end up in one', async (t) => {
  // Another file by now, which the server says.
  const a = await setUp(t, send(film, '"one"', 150_000));
  await a.make().run();
  a.s.answer = send(other, '"two"');
  assert.equal((await a.make().run()).kind, 'done');
  assert.ok(a.here().equals(other));
  // One that can't say: the size tells.
  const b = await setUp(t, send(film));
  b.part(film.subarray(0, 1000));
  const longer = Buffer.concat([other, other]);
  b.s.answer = (q, res) => send(longer, String(q.headers['if-range'] ?? '"x"'))(q, res);
  assert.equal((await b.make({ stamp: '"one"', size: film.length }).run()).kind, 'done');
  assert.ok(b.here().equals(longer));
});

test('takes the whole file from a server that can’t go on', async (t) => {
  const { make, part, here } = await setUp(t, (_, res) => res.end(film));
  part(film.subarray(0, 5000));
  assert.equal((await make().run()).kind, 'done');
  assert.ok(here().equals(film));
});

test('finishes one that was all here, and starts over when there’s more than there is', async (t) => {
  const a = await setUp(t, send(film));
  a.part(film);
  assert.equal((await a.make().run()).kind, 'done');
  assert.ok(a.here().equals(film));
  const b = await setUp(t, send(film));
  b.part(Buffer.concat([film, film]));
  assert.equal((await b.make().run()).kind, 'done');
  assert.ok(b.here().equals(film));
});

test('says why it can’t', async (t) => {
  const { s, make, target } = await setUp(t, (_, res) => res.writeHead(403).end());
  assert.deepEqual(await make().run(), { kind: 'failed', why: 'server', status: 403 });
  s.answer = (_, res) => res.writeHead(503).end();
  assert.deepEqual(await make().run(), { kind: 'dropped', moved: false, status: 503 }, 'it may come right');
  s.answer = send(film);
  assert.deepEqual(await make({ room: async () => 1000 }).run(), { kind: 'failed', why: 'space' });
  assert.equal(await sizeOf(target), 0);
  s.close();
  assert.deepEqual(await make().run(), { kind: 'dropped', moved: false, status: 0 });
  // A file where the folder should be.
  fs.rmSync(path.dirname(target), { recursive: true, force: true });
  fs.writeFileSync(path.dirname(target), '');
  assert.deepEqual(await make().run(), { kind: 'failed', why: 'disk' });
});

test('stops when told, and keeps what’s here', async (t) => {
  const { make, target } = await setUp(t, (_, res) => {
    res.writeHead(200, { 'Content-Length': film.length, ETag: '"one"' });
    res.write(film.subarray(0, 100_000));
  });
  const f = make();
  const over = f.run();
  while (!(await partSize(target))) await new Promise((r) => setTimeout(r, 5));
  f.cancel();
  assert.deepEqual(await over, { kind: 'cancelled' });
  assert.ok((await partSize(target)) > 0);
});

test('after a crash the end is fetched again', async (t) => {
  const { part, target } = await setUp(t, send(film));
  part(film);
  await cutLooseEnd(target);
  assert.equal(await partSize(target), 0, 'less than what may not have reached the disk');
  await cutLooseEnd(path.join(target, 'not there'));
});

test('tells how fast it goes', () => {
  const s = new Speed();
  assert.equal(s.add(1000, 0), 0);
  assert.equal(s.add(2000, 1e6), 0, 'too early to say');
  assert.equal(s.add(3000, 2e6), 1e6);
  const slower = s.add(4000, 2e6);
  assert.ok(slower > 5e5 && slower < 1e6, 'evened out over some seconds');
  assert.equal(s.add(5000, 0), 0, 'it started over');
});

test('waits longer each time', () => {
  assert.deepEqual([0, 1, 2, 3, 7, 50].map(retryAfter), [5000, 5000, 10_000, 20_000, 300_000, 300_000]);
});

test('is patient with a file something else holds on to', async () => {
  let n = 0;
  const busy = () => (++n < 3 ? Promise.reject(Object.assign(new Error('busy'), { code: 'EBUSY' })) : Promise.resolve('moved'));
  assert.equal(await patiently(busy), 'moved');
  await assert.rejects(patiently(() => Promise.reject(Object.assign(new Error('gone'), { code: 'ENOENT' }))), { code: 'ENOENT' });
});

test('small files are written whole or not at all', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-save-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'deep', 'settings.json');
  saveFile(file, 'one');
  saveFile(file, 'two');
  assert.equal(fs.readFileSync(file, 'utf8'), 'two');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['settings.json']);
  // It can't be written: what's there stays, and the app goes on.
  fs.mkdirSync(`${file}.new`);
  t.mock.method(console, 'error', () => {});
  saveFile(file, 'three');
  assert.equal(fs.readFileSync(file, 'utf8'), 'two');
});
