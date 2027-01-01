// The desktop's downloads (electron/downloads.ts) from a real Jellyfin server.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { before, test, type TestContext } from 'node:test';
import { authHeader, type Jellyfin } from '../../src/api/jellyfin';
import { Downloads } from '../../electron/downloads';
import { carryOn, TICKS } from '../../electron/playerInfo';
import type { DownloadSize } from '../../electron/smaller';
import { until } from '../support/server';
import { named, signIn, slowly } from './real';

let jf: Jellyfin;
before(async () => {
  jf = await signIn('downloads');
});

function downloads(t: TestContext, as: Pick<Jellyfin, 's'> = jf, more = { saveEmbeddedSubtitles: false }, size: DownloadSize = 'original') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-downloads-'));
  const d = new Downloads({
    file: path.join(root, 'downloads.json'),
    folder: () => path.join(root, 'Films'),
    session: () => as.s,
    authHeader: (s) => authHeader(s.token),
    deviceId: () => 'checks-downloads',
    size: () => size,
    trackMemory: () => undefined,
    emit: () => undefined,
    patch: () => undefined,
    busy: () => undefined,
    ...more,
  });
  t.after(() => {
    d.stop();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return d;
}
const sum = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const here = (d: Downloads, id: string) => until(() => d.entry(id)?.state === 'done' && d.entry(id)?.art, 60_000).catch(() => assert.fail(JSON.stringify(d.entry(id))));

test('a film, whole, with its artwork and its subtitles', { timeout: 90_000 }, async (t) => {
  const film = await named(jf, 'Northbound');
  const d = downloads(t);
  assert.equal(await d.start(film.Id), null);
  await here(d, film.Id);
  await until(() => d.entry(film.Id)!.subtitles.length === 1, 20_000);
  const e = d.entry(film.Id)!;
  assert.equal(path.basename(e.folder), 'Northbound (2023)');
  const file = path.join(e.folder, e.file);
  const res = await fetch(`${jf.s.server}/Items/${film.Id}/Download`, { headers: { Authorization: authHeader(jf.s.token) } });
  assert.equal(sum(fs.readFileSync(file)), sum(new Uint8Array(await res.arrayBuffer())), 'the same file as the server’s');
  assert.match(fs.readFileSync(path.join(e.folder, e.subtitles[0].file), 'utf8'), /\(DE\) Every light/);
  assert.ok((await d.local(film.Id))!.path.endsWith('.mkv'));
});

test('one that’s paused goes on from there', { timeout: 90_000 }, async (t) => {
  const film = await named(jf, 'Northbound');
  const line = await slowly(t);
  const d = downloads(t, { s: { ...jf.s, server: line.url } });
  await d.start(film.Id);
  await until(() => (d.entry(film.Id)?.bytes ?? 0) > 1_000_000, 20_000);
  d.pause([film.Id]);
  const had = d.entry(film.Id)!.bytes;
  assert.ok(had < d.entry(film.Id)!.total, 'it was still coming');
  line.hurry();
  d.goOn([film.Id]);
  await here(d, film.Id);
  const e = d.entry(film.Id)!;
  assert.equal(fs.statSync(path.join(e.folder, e.file)).size, (await jf.item(film.Id)).MediaSources![0].Size);
});

test('for the Mac, the subtitles that are inside the file as well', { timeout: 90_000 }, async (t) => {
  const film = await named(jf, 'Northbound');
  const d = downloads(t, jf, { saveEmbeddedSubtitles: true });
  await d.start(film.Id);
  await here(d, film.Id);
  await until(() => d.entry(film.Id)!.subtitles.length === 4, 30_000).catch(() => assert.fail(JSON.stringify(d.entry(film.Id)!.subtitles)));
  const e = d.entry(film.Id)!;
  const all = e.subtitles.map((s) => fs.readFileSync(path.join(e.folder, s.file), 'utf8')).join('\n');
  for (const line of ['Every light has a story.', '每一盏灯都有故事。', 'The harbor, by night', '(DE) Every light']) assert.ok(all.includes(line), line);
});

/** With the server's own ffmpeg: this machine needs none. */
const within = (tool: string, ...args: string[]) => execFileSync('docker', ['exec', 'marquee-server', 'sh', '-c', `/usr/lib/jellyfin-ffmpeg/${tool} ${args.map((a) => `'${a}'`).join(' ')} 2>&1`], { encoding: 'utf8' });

test('a smaller copy that the server makes, broken off and gone on with', { timeout: 240_000 }, async (t) => {
  const film = await named(jf, 'The Quiet Orchard (2021)');
  const d = downloads(t, jf, undefined, 1080);
  assert.equal(await d.start(film.Id), null);
  const e = () => d.entry(film.Id)!;
  await until(() => e().bytes > 20_000_000, 90_000).catch(() => assert.fail(JSON.stringify(e())));
  d.pause([film.Id]);
  const had = e().bytes;
  assert.equal(e().state, 'paused');
  d.goOn([film.Id]);
  await until(() => e().bytes > had, 60_000);
  await until(() => e().state === 'done', 150_000).catch(() => assert.fail(JSON.stringify(e())));
  const { Size = 0, Path = '' } = (await jf.item(film.Id)).MediaSources![0] as { Size?: number; Path?: string };
  assert.ok(e().total < Size * 0.85, `${e().total} of ${Size}`);

  execFileSync('docker', ['cp', path.join(e().folder, e().file), 'marquee-server:/tmp/copy.mp4']);
  const about = within('ffprobe', '-v', 'error', '-count_packets', '-show_entries', 'stream=codec_name,width,height,nb_read_packets:format=duration', '-of', 'json', '/tmp/copy.mp4');
  const { streams, format } = JSON.parse(about);
  assert.deepEqual([streams[0].codec_name, streams[0].width, streams[0].height, streams[1].codec_name], ['h264', 1920, 1080, 'aac'], about);
  assert.ok(Math.abs(format.duration - 330) < 1, about);
  // All of it is there, once: ten pictures a second.
  assert.ok(Math.abs(streams[0].nb_read_packets - 3300) < 5, about);
  // One after the other, across the break too.
  const times = within('ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'packet=dts_time', '-of', 'csv=p=0', '/tmp/copy.mp4').split('\n').filter(Boolean).map(parseFloat);
  const steps = times.slice(1).map((s, i) => s - times[i]);
  assert.ok(Math.min(...steps) > 0.05 && Math.max(...steps) < 0.25, `${Math.min(...steps)} to ${Math.max(...steps)} s apart`);
  // And a jump leads to the same picture as in the film.
  for (const at of ['7.3', '121.6', '251.2', '321.5']) {
    const said = within('ffmpeg', '-v', 'info', '-nostdin', '-ss', at, '-i', '/tmp/copy.mp4', '-ss', at, '-i', Path, '-frames:v', '1', '-lavfi', '[0:v]setpts=0[a];[1:v]setpts=0[b];[a][b]ssim', '-f', 'null', '-');
    const same = Number(/SSIM .*All:([\d.]+)/.exec(said)?.[1]);
    assert.ok(same > 0.9, `at ${at} s: ${same}\n${said.slice(-600)}`);
  }
});

test('where it was left without a connection goes to the server', { timeout: 60_000 }, async (t) => {
  const episode = await named(jf, 'Static');
  const d = downloads(t);
  await d.start(episode.Id);
  await until(() => d.entry(episode.Id)?.state === 'done', 60_000);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  d.savePosition(episode.Id, 150 * TICKS, false);
  // For a while the player would tell it itself.
  t.mock.timers.tick(60_000);
  assert.equal(await d.sync(), true);
  assert.equal(carryOn(await jf.item(episode.Id)), 150 * TICKS);
  assert.equal(d.entry(episode.Id)!.unsynced, false);
});

test('an account that may not download hears why', async (t) => {
  const guest = await signIn('guest');
  const d = downloads(t, guest);
  assert.equal(await d.start((await named(guest, 'Northbound')).Id), 'The server doesn’t allow downloads for your account.');
  assert.deepEqual(d.entries(), []);
});
