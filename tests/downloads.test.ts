// The desktop's downloads from start to finish, with a small server and a folder of their own.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { Downloads } from '../electron/downloads';
import type { DownloadSize } from '../electron/smaller';
import type { DownloadsInfo, Session } from '../electron/types';
import parts from './examples/pieces.json';
import { setOnline } from './support/electron';
import { json, serve, until, type Answer } from './support/server';

const bytes = randomBytes(300_000);
const MIN = 600_000_000;

const film = (id = 'm1', more: object = {}) => ({
  Id: id,
  Name: 'Low Tide',
  Type: 'Movie',
  ProductionYear: 2023,
  RunTimeTicks: 100 * MIN,
  BackdropImageTags: ['tag'],
  UserData: { PlaybackPositionTicks: 0 },
  MediaSources: [{ Id: `${id}-src`, Container: 'mkv', Size: bytes.length, MediaStreams: [{ Type: 'Subtitle', Index: 2, Codec: 'subrip', IsExternal: true }] }],
  ...more,
});

/** A Jellyfin server with one film, as far as downloads ask. `film` answers for the file itself. */
async function setUp(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-downloads-'));
  const made: Downloads[] = [];
  // In one go and in this order: something may still be on its way into the folder.
  t.after(() => {
    for (const d of made) d.stop();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  });
  const it = { items: [film()] as any[], file: whole as Answer, size: 'original' as DownloadSize, copy: true, show: undefined as Show | undefined };
  const s = await serve(t, (q, res) => {
    const [p] = q.path.split('?');
    if (p.endsWith('/Download')) return it.file(q, res);
    if (p.startsWith('/Items/') && p.includes('/Images/')) return void res.writeHead(200, { 'Content-Type': 'image/png' }).end('picture');
    if (p.endsWith('/PlaybackInfo')) {
      const Id = JSON.parse(q.body).MediaSourceId;
      return void json(res, { PlaySessionId: 'copy', MediaSources: [{ Id, TranscodingUrl: it.copy ? '/videos/it/main.m3u8?key=1' : undefined }] });
    }
    if (p === '/videos/it/main.m3u8') return void res.end(parts.list);
    if (p.startsWith('/videos/it/')) return void res.end(Buffer.from(p.endsWith('/-1.mp4') ? parts.head : parts.pieces[parseInt(p.split('/').pop()!, 10)], 'hex'));
    if (it.show && (p === '/Shows/NextUp' || p.endsWith('/Episodes') || q.path.includes('parentId='))) return void json(res, { Items: it.show(q.path) });
    if (p.startsWith('/Items/')) return void json(res, it.items.find((x) => x.Id === p.split('/')[2]) ?? {}, 200);
    if (p === '/Items') return void json(res, { Items: it.items });
    if (p.startsWith('/MediaSegments/')) return void json(res, { Items: [{ Type: 'Intro', StartTicks: 0, EndTicks: MIN, Extra: 1 }] });
    if (p.includes('/Subtitles/')) return void res.end('1\n00:00:01,000 --> 00:00:02,000\nHello\n');
    res.writeHead(204).end();
  });
  let session: Session | null = { server: s.url, token: 't', userId: 'ann', userName: 'Ann' };
  const folder = path.join(root, 'Films');
  const make = () => {
    const d = new Downloads({
      file: path.join(root, 'data', 'downloads.json'),
      folder: () => folder,
      session: () => session,
      authHeader: (x) => `Token="${x.token}"`,
      deviceId: () => 'this one',
      size: () => it.size,
      trackMemory: () => undefined,
      saveEmbeddedSubtitles: false,
      emit: (info) => told.push(info),
      patch: () => {},
      busy: (on) => busy.push(on),
    });
    made.push(d);
    return d;
  };
  const busy: boolean[] = [];
  /** Every change to the list that the screens heard of. */
  const told: DownloadsInfo[] = [];
  const files = (d: Downloads, id = 'm1') => fs.readdirSync(d.entry(id)!.folder).sort();
  const signIn = (x: Session | null) => (session = x);
  return { it, s, root, folder, make, busy, told, files, session: session!, signIn };
}

/** What the server says of a show, for the address asked. */
type Show = (path: string) => any[];

const whole: Answer = (q, res) => {
  const from = Number(/^bytes=(\d+)-/.exec(q.headers.range ?? '')?.[1] ?? 0);
  const head = { ETag: '"one"', 'Content-Length': bytes.length - from };
  res.writeHead(from ? 206 : 200, from ? { ...head, 'Content-Range': `bytes ${from}-${bytes.length - 1}/${bytes.length}` } : head).end(bytes.subarray(from));
};
/** Sends a part of it and then nothing more, until the connection is closed. */
const stuck: Answer = (_, res) => {
  res.writeHead(200, { ETag: '"one"', 'Content-Length': bytes.length });
  res.write(bytes.subarray(0, 100_000));
};
const state = (d: Downloads, id = 'm1') => d.entry(id)?.state;

test('a film comes with its artwork, subtitles and what can be skipped', async (t) => {
  const { make, files, folder, busy, s } = await setUp(t);
  const d = make();
  assert.equal(await d.start('m1'), null);
  await until(() => state(d) === 'done' && d.entry('m1')!.subtitles.length && d.entry('m1')!.art && d.entry('m1')!.segments);
  const e = d.entry('m1')!;
  assert.equal(e.folder, path.join(folder, 'Low Tide (2023)'));
  assert.deepEqual(files(d), ['Low Tide (2023).mkv', 'art.png', 'subtitle-2.srt']);
  assert.ok(fs.readFileSync(path.join(e.folder, e.file)).equals(bytes));
  assert.deepEqual(e.segments, [{ Type: 'Intro', StartTicks: 0, EndTicks: MIN }]);
  assert.deepEqual(busy, [true, false]);
  assert.ok(s.asked.every((q) => q.headers.authorization === 'Token="t"'));
  assert.equal((await d.local('m1'))!.subtitles[0].format, 'srt');
  assert.equal(await d.start('m1'), null, 'it’s here already');
  assert.equal(s.asked.filter((q) => q.path.endsWith('/Download')).length, 1);
});

test('one that was paused goes on from there, also after a restart', async (t) => {
  const { it, make, s } = await setUp(t);
  it.file = stuck;
  const d = make();
  await d.start('m1');
  await until(async () => (await fs.promises.stat(path.join(d.entry('m1')!.folder, 'Low Tide (2023).mkv.part')).catch(() => null))?.size === 100_000);
  d.pause(['m1']);
  assert.equal(state(d), 'paused');
  await until(() => d.entry('m1')!.bytes === 100_000);

  it.file = whole;
  const again = make();
  await again.look();
  assert.equal(state(again), 'paused', 'it waits to be asked');
  again.goOn(['m1']);
  await until(() => state(again) === 'done');
  assert.equal(s.asked.filter((q) => q.path.endsWith('/Download')).pop()!.headers.range, 'bytes=100000-');
  assert.ok(fs.readFileSync(path.join(again.entry('m1')!.folder, 'Low Tide (2023).mkv')).equals(bytes));
});

test('several at once are one change to the list', async (t) => {
  const { it, make, folder, told } = await setUp(t);
  const ids = ['m1', 'm2', 'm3', 'm4'];
  it.items = ids.map((id) => film(id, { Name: `Film ${id}` }));
  it.file = (q, res) => (q.path.includes('m2') ? stuck : whole)(q, res);
  const d = make();
  for (const id of ids) await d.start(id);
  const states = () => ids.map((id) => state(d, id));
  await until(() => state(d) === 'done' && d.entry('m2')!.bytes === 0 && state(d, 'm2') === 'downloading');
  const changes = (what: () => void) => {
    const before = told.length;
    what();
    return told.length - before;
  };

  assert.equal(changes(() => d.pause(['m1', 'm2', 'm3'])), 1);
  assert.deepEqual(states(), ['done', 'paused', 'paused', 'queued'], 'the one that’s here stays here');
  await until(() => state(d, 'm4') === 'done');
  assert.deepEqual(states(), ['done', 'paused', 'paused', 'done'], 'the one behind them has gone on');
  assert.equal(changes(() => d.pause(['m2', 'm4', 'other'])), 0);

  d.goOn(ids);
  assert.deepEqual(states(), ['done', 'queued', 'queued', 'done']);
  await until(() => state(d, 'm2') === 'downloading');

  // One that's here, the one that's coming down, and one that waits.
  assert.equal(changes(() => d.remove(['m1', 'm2', 'm3', 'other'])), 1);
  assert.deepEqual(d.entries().map((e) => e.itemId), ['m4']);
  await until(() => fs.readdirSync(folder).length === 1);
  assert.deepEqual(fs.readdirSync(folder), ['Film m4 (2023)']);
  assert.equal(changes(() => d.remove(['m1'])), 0);
});

test('waits for the server, and for a network, as long as it takes', async (t) => {
  const { it, make } = await setUp(t);
  t.after(() => setOnline(true));
  it.file = (_, res) => res.destroy();
  const d = make();
  await d.start('m1');
  await until(() => state(d) === 'retrying');
  setOnline(false);
  d.resume();
  await until(() => state(d) === 'waiting');
  setOnline(true);
  it.file = whole;
  assert.equal(await d.sync(), false);
  await until(() => state(d) === 'done');
});

test('stops when the server signs the person out, and goes on once they’re back', async (t) => {
  const { it, make } = await setUp(t);
  it.file = (_, res) => res.writeHead(401).end();
  const d = make();
  await d.start('m1');
  await until(() => state(d) === 'stopped');
  assert.equal(d.entry('m1')!.error, 'You were signed out by the server.');
  it.file = whole;
  d.resume();
  await until(() => state(d) === 'done');
});

test('says why one can’t be downloaded', async (t) => {
  const { it, make, signIn, session } = await setUp(t);
  const d = make();
  it.items = [film('m1', { CanDownload: false }), film('m2', { MediaSources: [{ Id: 'x', IsRemote: true }] }), film('m3', { MediaSources: [{ Id: 'x', Size: 9e18 }] })];
  assert.equal(await d.start('m1'), 'The server doesn’t allow downloads for your account.');
  assert.equal(await d.start('m2'), 'This title can’t be downloaded.');
  assert.match((await d.start('m3'))!, /^There isn’t enough space: Low Tide needs .* is free\.$/);
  signIn(null);
  assert.equal(await d.start('m1'), 'Sign in to download.');
  signIn({ ...session, server: 'http://127.0.0.1:1' });
  assert.equal(await d.start('m1'), 'Couldn’t reach the server.');
  assert.deepEqual(d.entries(), []);
});

test('never touches what isn’t its own', async (t) => {
  const { make, folder } = await setUp(t);
  const theirs = path.join(folder, 'Low Tide (2023)');
  fs.mkdirSync(theirs, { recursive: true });
  fs.writeFileSync(path.join(theirs, 'Low Tide (2023).mkv'), 'their own copy');
  const d = make();
  await d.start('m1');
  await until(() => state(d) === 'done' && d.entry('m1')!.subtitles.length && d.entry('m1')!.art);
  const mine = d.entry('m1')!.folder;
  assert.equal(mine, `${theirs} 2`);
  fs.writeFileSync(path.join(mine, 'notes.txt'), 'theirs too');
  d.remove(['m1']);
  await until(() => fs.readdirSync(mine).length === 1);
  assert.deepEqual(fs.readdirSync(mine), ['notes.txt']);
  assert.equal(fs.readFileSync(path.join(theirs, 'Low Tide (2023).mkv'), 'utf8'), 'their own copy');
  assert.deepEqual(d.entries(), []);
});

test('each person has their own', async (t) => {
  const { make, signIn, session } = await setUp(t);
  const d = make();
  await d.start('m1');
  await until(() => state(d) === 'done');
  signIn({ ...session, userId: 'ben' });
  assert.deepEqual(d.entries(), []);
  assert.equal(await d.local('m1'), null);
  signIn({ ...session, server: 'http://another.address' });
  assert.equal(d.entries().length, 1, 'the same person, with the server at another address');
});

test('where a film was left goes to the server, and comes from it', { timeout: 10_000 }, async (t) => {
  const { it, make, s } = await setUp(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const d = make();
  await d.start('m1');
  await until(() => state(d) === 'done');
  d.savePosition('m1', 40 * MIN, false);
  assert.equal(d.entry('m1')!.unsynced, true);
  assert.equal(await d.sync(), false, 'it’s still being watched: the player tells the server itself');
  // Known after a restart too.
  t.mock.timers.tick(60_000);
  const again = make();
  assert.equal(again.entry('m1')!.positionTicks, 40 * MIN);
  assert.equal(await again.sync(), true);
  const told = s.asked.find((q) => q.path === '/Sessions/Playing/Stopped')!;
  assert.equal(JSON.parse(told.body).PositionTicks, 40 * MIN);
  assert.equal(again.entry('m1')!.unsynced, false);
  // Watched to the end somewhere else.
  t.mock.timers.tick(60_000);
  it.items = [film('m1', { UserData: { PlaybackPositionTicks: 0, Played: true, LastPlayedDate: new Date().toISOString() } })];
  assert.equal(await again.sync(), false);
  assert.deepEqual([again.entry('m1')!.positionTicks, again.entry('m1')!.played], [0, true]);
});

test('watching into the credits counts as watched', async (t) => {
  const { make } = await setUp(t);
  const d = make();
  await d.start('m1');
  await until(() => state(d) === 'done');
  d.savePosition('m1', 95 * MIN, false);
  assert.deepEqual([d.entry('m1')!.positionTicks, d.entry('m1')!.played], [0, true]);
});

test('notices a file that’s gone', async (t) => {
  const { make } = await setUp(t);
  const d = make();
  await d.start('m1');
  await until(() => state(d) === 'done');
  const e = d.entry('m1')!;
  fs.rmSync(path.join(e.folder, e.file));
  await d.look();
  assert.equal(state(d), 'failed');
  assert.equal(d.entry('m1')!.error, 'The file isn’t on this computer any more.');
  // Put back.
  fs.writeFileSync(path.join(e.folder, e.file), bytes);
  await d.look();
  assert.equal(state(d), 'done');
  // Also when something else about it changes in the middle of the look.
  fs.rmSync(path.join(e.folder, e.file));
  const looked = d.look();
  d.savePosition('m1', 10 * MIN, false);
  await looked;
  assert.deepEqual([state(d), d.entry('m1')!.positionTicks], ['failed', 10 * MIN]);
});

test('serves its files with ranges, and nothing else', async (t) => {
  const { make, root } = await setUp(t);
  const d = make();
  await d.start('m1');
  await until(() => state(d) === 'done');
  const get = (p: string, range?: string) => d.serve(new Request(`marquee-media://dl/${p}`, { headers: range ? { range } : {} }));
  const name = encodeURIComponent('Low Tide (2023).mkv');
  const all = await get(`m1/${name}`);
  assert.equal(all.status, 200);
  assert.ok(Buffer.from(await all.arrayBuffer()).equals(bytes));
  const some = await get(`m1/${name}`, 'bytes=10-19');
  assert.equal(some.status, 206);
  assert.equal(some.headers.get('content-range'), `bytes 10-19/${bytes.length}`);
  assert.ok(Buffer.from(await some.arrayBuffer()).equals(bytes.subarray(10, 20)));
  assert.equal(Buffer.from(await (await get(`m1/${name}`, 'bytes=-5')).arrayBuffer()).length, 5);
  assert.equal((await get(`m1/${name}`, `bytes=${bytes.length}-`)).status, 416);
  fs.writeFileSync(path.join(root, 'secret.txt'), 'no');
  for (const p of ['m1/secret.txt', `m1/${encodeURIComponent('../../secret.txt')}`, 'm2/x', 'm1', '%', '']) assert.equal((await get(p)).status, 404, p);
});

test('a list that can’t be read is kept aside', async (t) => {
  const { make, root } = await setUp(t);
  const file = path.join(root, 'data', 'downloads.json');
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, '{"entries":[{"itemId":');
  const d = make();
  assert.deepEqual(d.entries(), []);
  await d.start('m1');
  await until(() => state(d) === 'done');
  assert.equal(fs.readFileSync(`${file}.unreadable`, 'utf8'), '{"entries":[{"itemId":');
});

// ---------- Smaller copies ----------

/** A film that's worth a smaller copy: some 20 Mbps, with a sound in two languages and subtitles inside it. */
const large = (id = 'm1', more: object = {}) =>
  film(id, {
    MediaSources: [
      {
        Id: `${id}-src`, Container: 'mkv', Size: 15e9, Bitrate: 20e6, RunTimeTicks: 100 * MIN, DefaultAudioStreamIndex: 1,
        MediaStreams: [
          { Type: 'Video', Index: 0, Codec: 'hevc', Width: 3840, Height: 2160 },
          { Type: 'Audio', Index: 1, Codec: 'truehd', Language: 'eng', Channels: 8 },
          { Type: 'Audio', Index: 2, Codec: 'ac3', Language: 'jpn', Channels: 2 },
          { Type: 'Subtitle', Index: 3, Codec: 'subrip', Language: 'eng', IsExternal: false },
        ],
      },
    ],
    ...more,
  });

test('a smaller copy is made by the server, with the sound that was chosen and all of its text', async (t) => {
  const { it, make, files, s } = await setUp(t);
  it.items = [large()];
  it.size = 720;
  const d = make();
  assert.equal(await d.start('m1', undefined, { audioIndex: 2 }), null);
  assert.equal(d.entry('m1')!.total, 3_300_000_000, 'at most');
  await until(() => state(d) === 'done' && d.entry('m1')!.subtitles.length && d.entry('m1')!.art);
  const e = d.entry('m1')!;
  assert.deepEqual(files(d), ['Low Tide (2023).mp4', 'art.png', 'subtitle-3.srt']);
  assert.ok(fs.readFileSync(path.join(e.folder, e.file)).equals(Buffer.from(parts.whole, 'hex')));
  assert.deepEqual([e.total, e.copy!.height, e.copy!.audio], [parts.whole.length / 2, 720, 2]);
  assert.deepEqual(e.item.MediaSources[0].MediaStreams.map((x: any) => [x.Index, x.Codec]), [[0, 'h264'], [2, 'aac'], [3, 'subrip']]);
  await until(() => s.asked.some((q) => q.method === 'DELETE'));
  assert.equal(s.asked.find((q) => q.method === 'DELETE')!.path, '/Videos/ActiveEncodings?deviceId=this+one&playSessionId=copy');
  assert.ok(!s.asked.some((q) => q.path.endsWith('/Download')));
  assert.ok(!fs.readFileSync(path.join(e.folder, '../../data/downloads.json'), 'utf8').includes('key=1'), 'the address has the person’s key in it');
});

test('a small file comes as it is', async (t) => {
  const { it, make } = await setUp(t);
  it.size = 1080;
  const d = make();
  await d.start('m1');
  await until(() => state(d) === 'done');
  assert.deepEqual([d.entry('m1')!.copy, d.entry('m1')!.file], [undefined, 'Low Tide (2023).mkv']);
});

test('a server that makes no copies says so, and the original comes once that’s chosen', async (t) => {
  const { it, make } = await setUp(t);
  it.items = [large()];
  Object.assign(it, { size: 1080, copy: false });
  const d = make();
  await d.start('m1');
  await until(() => state(d) === 'failed');
  assert.match(d.entry('m1')!.error!, /^Your server can’t make a smaller copy\. Choose Original/);
  it.size = 'original';
  d.goOn(['m1']);
  await until(() => state(d) === 'done');
  assert.deepEqual([d.entries().length, d.entry('m1')!.copy, d.entry('m1')!.file], [1, undefined, 'Low Tide (2023).mkv']);
});

// ---------- A show's next episodes ----------

/** A show of six episodes, of which the first `seen` have been watched. */
function aShow(it: Awaited<ReturnType<typeof setUp>>['it'], o = { seen: 0 }) {
  const list = () =>
    [1, 2, 3, 4, 5, 6].map((n) =>
      film(`e${n}`, { Name: `Part ${n}`, Type: 'Episode', SeriesId: 'show', SeriesName: 'Harbor Lights', ParentIndexNumber: 1, IndexNumber: n, UserData: { Played: n <= o.seen, PlaybackPositionTicks: 0, LastPlayedDate: new Date(n * 1000).toISOString() } }),
    );
  Object.defineProperty(it, 'items', { get: list });
  it.show = (p) => {
    if (p.startsWith('/Shows/NextUp')) return list().slice(o.seen, o.seen + 1);
    if (p.includes('parentId=')) return list().slice(Math.max(0, o.seen - 1), o.seen);
    const from = new URLSearchParams(p.split('?')[1]).get('startItemId');
    return list().slice(list().findIndex((e) => e.Id === from));
  };
  return o;
}
const ids = (d: Downloads) => d.entries().map((e) => e.itemId).sort().join();
const allHere = (d: Downloads, which: string) => until(() => ids(d) === which && d.entries().every((e) => e.state === 'done')).catch(() => assert.fail(`${ids(d)}: ${d.entries().map((e) => e.state)}`));

test('a show’s next three episodes come by themselves, and go once they’ve been watched', async (t) => {
  const { it, make } = await setUp(t);
  const show = aShow(it);
  const d = make();
  assert.equal(await d.follow('show', true), null);
  assert.deepEqual((await d.info()).following, [{ seriesId: 'show', why: undefined }]);
  await allHere(d, 'e1,e2,e3');
  assert.ok(d.entries().every((e) => e.auto));

  // Watched to the end: it stays while it's open, and until the server knows.
  d.savePosition('e1', 99 * MIN, false);
  await d.lookAhead();
  assert.equal(ids(d), 'e1,e2,e3');
  show.seen = 1;
  d.savePosition('e1', 0, true);
  await allHere(d, 'e1,e2,e3,e4');
  await d.sync(true);
  await allHere(d, 'e2,e3,e4');

  // Also known after a restart, and when it was watched on another device.
  show.seen = 3;
  const again = make();
  await again.sync();
  await allHere(again, 'e4,e5,e6');
});

test('one that’s removed by hand stays away, and one that was asked for stays here', async (t) => {
  const { it, make } = await setUp(t);
  const show = aShow(it);
  const first = make();
  await first.start('e1');
  await first.follow('show', true);
  await allHere(first, 'e1,e2,e3');
  first.remove(['e2']);
  await allHere(first, 'e1,e3,e4');
  first.stop();
  const d = make(); // after a restart too
  show.seen = 1;
  await d.sync(true);
  await allHere(d, 'e1,e3,e4,e5');
  assert.equal(await d.start('e2'), null);
  await allHere(d, 'e1,e2,e3,e4,e5');
  assert.equal(d.entry('e2')!.auto, undefined);
});

test('no longer: those that are here stay, and the others don’t come', async (t) => {
  const { it, make } = await setUp(t);
  const show = aShow(it);
  it.file = (q, res) => (q.path.includes('e2') ? stuck : whole)(q, res);
  const d = make();
  await d.follow('show', true);
  await until(() => state(d, 'e1') === 'done' && state(d, 'e2') === 'downloading' && state(d, 'e3') === 'queued');
  assert.equal(await d.follow('show', false), null);
  assert.equal(ids(d), 'e1');
  show.seen = 1;
  await d.sync(true);
  await d.lookAhead();
  assert.equal(ids(d), 'e1', 'it’s theirs now');
  assert.deepEqual((await d.info()).following, []);
});

test('says what keeps a show’s episodes from coming', async (t) => {
  const { it, make } = await setUp(t);
  aShow(it);
  const list = it.items.map((e) => ({ ...e, MediaSources: [{ Id: 'x', Size: 9e18 }] }));
  Object.defineProperty(it, 'items', { get: () => list });
  const d = make();
  assert.match((await d.follow('show', true))!, /^There isn’t enough space: Part 1 needs/);
  assert.match((await d.info()).following[0].why!, /^There isn’t enough space/);
});
