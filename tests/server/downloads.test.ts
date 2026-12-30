// The desktop's downloads (electron/downloads.ts) from a real Jellyfin server.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { before, test, type TestContext } from 'node:test';
import { authHeader, type Jellyfin } from '../../src/api/jellyfin';
import { Downloads } from '../../electron/downloads';
import { carryOn, TICKS } from '../../electron/playerInfo';
import { until } from '../support/server';
import { named, signIn, slowly } from './real';

let jf: Jellyfin;
before(async () => {
  jf = await signIn('downloads');
});

function downloads(t: TestContext, as: Pick<Jellyfin, 's'> = jf, more = { saveEmbeddedSubtitles: false }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-downloads-'));
  const d = new Downloads({
    file: path.join(root, 'downloads.json'),
    folder: () => path.join(root, 'Films'),
    session: () => as.s,
    authHeader: (s) => authHeader(s.token),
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
