// The Windows player (electron/playback.ts) with a real mpv and a real Jellyfin server: films and episodes as they are,
// smaller versions the server makes, and what it hears of all that. One after the other, as one person watches.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test, type TestContext } from 'node:test';
import type { Jellyfin } from '../../src/api/jellyfin';
import { carryOn, TICKS } from '../../electron/playerInfo';
import { langKey } from '../../electron/tracks';
import { playerWith } from '../support/player';
import { until } from '../support/server';
import { named, names, real, signIn } from './real';

const MPV = path.resolve('tests/server/mpv.sh');
let jf: Jellyfin;
let admin: Jellyfin;
// mpv's pipe is a socket in the current folder here.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-mpv-'));
before(async () => {
  admin = await signIn('admin');
  jf = await signIn('player');
  process.chdir(dir);
});
after(() => {
  process.chdir(os.tmpdir());
  fs.rmSync(dir, { recursive: true, force: true });
});

const player = (t: TestContext) => playerWith(t, jf.s, MPV, { deviceId: () => 'checks-mpv' });
type Player = ReturnType<typeof player>;
const plays = (p: Player, from: number, ms = 20_000) => until(() => p.state.position > from + 1 && !p.state.loading && !p.state.buffering, ms).catch(() => assert.fail(`It isn’t past ${from} s: ${JSON.stringify({ at: p.state.position, loading: p.state.loading, status: p.state.status, events: p.events, notes: p.notes })}`));
const tracks = (p: Player, type: string) => p.state.tracks.filter((x) => x.type === type);
const on = (p: Player, type: string) => tracks(p, type).find((x) => x.selected);
/** What the server's dashboard says of this player. */
const dashboard = async () => (await admin.get<any[]>('/Sessions')).find((s) => s.DeviceId === 'checks-mpv');
const stop = async (p: Player) => {
  p.playback.stop();
  await p.playback.finish();
};

test('a film plays as it is, and goes on where it was left', { timeout: 90_000 }, async (t) => {
  const film = await named(jf, 'Northbound');
  const p = player(t);
  await p.play(film.Id);
  await plays(p, 0);
  assert.equal(p.state.title, 'Northbound');
  assert.equal(p.state.subtitle, '2023');
  assert.ok(Math.abs(p.state.duration - 360) < 1, `${p.state.duration} s long`);
  assert.deepEqual(p.state.chapterNames, ['Setting Out', 'The Crossing', 'Landfall']);
  assert.ok(p.state.trickplay, 'the server’s own pictures are there for the timeline');
  assert.match(p.state.quality!.file, /^720p H\.264 · \d(\.\d)? Mbps$/);
  assert.deepEqual(p.state.quality!.limits.map((l) => l.height), [480, 360]);
  assert.deepEqual(tracks(p, 'audio').map((x) => [langKey(x.lang), x.channels]), [['eng', 2], ['fre', 6]]);
  assert.equal(tracks(p, 'sub').length, 4, JSON.stringify(tracks(p, 'sub')));
  assert.equal(on(p, 'audio')?.lang, 'eng');

  const said = await until(async () => (await dashboard())?.NowPlayingItem && true).then(dashboard);
  assert.equal(said.NowPlayingItem.Name, 'Northbound');
  assert.equal(said.Client, 'Marquee');
  assert.equal(said.PlayState.PlayMethod, 'DirectPlay');

  p.playback.command({ type: 'seek', to: 200 });
  await plays(p, 200);
  p.playback.command({ type: 'toggle-pause' });
  await until(() => p.state.paused);
  await until(async () => (await dashboard()).PlayState.IsPaused);
  const at = p.state.position;
  await stop(p);
  assert.equal(p.count('error'), 0);
  const left = carryOn(await jf.item(film.Id))! / TICKS;
  assert.ok(Math.abs(left - at) < 1.5, `left at ${at}, the server has ${left}`);
  await until(async () => !(await dashboard())?.NowPlayingItem);
  assert.deepEqual(names((await jf.resume()).Items), ['Northbound']);

  const again = player(t);
  await again.play(film.Id, { startTicks: left * TICKS });
  await plays(again, left);
  assert.ok(again.state.position < left + 20);
  await stop(again);
});

test('its other sound and subtitles, inside the file and beside it', { timeout: 60_000 }, async (t) => {
  const p = player(t);
  await p.play((await named(jf, 'Northbound')).Id);
  await plays(p, 0);
  p.playback.command({ type: 'aid', id: tracks(p, 'audio')[1].id });
  await until(() => langKey(on(p, 'audio')?.lang) === 'fre');
  for (const lang of ['chi', 'ger', 'eng']) {
    p.playback.command({ type: 'sid', id: tracks(p, 'sub').find((x) => langKey(x.lang) === lang)!.id });
    await until(() => langKey(on(p, 'sub')?.lang) === lang);
  }
  p.playback.command({ type: 'sid', id: 'no' });
  await until(() => !on(p, 'sub'));
  await plays(p, p.state.position);
  await stop(p);
  assert.deepEqual([p.count('error'), p.notes.filter((n) => /couldn/i.test(n))], [0, []]);
});

test('HEVC with Dolby sound plays as it is too', { timeout: 60_000 }, async (t) => {
  const p = player(t);
  await p.play((await named(jf, 'Paper Lanterns')).Id);
  await plays(p, 0);
  assert.equal(on(p, 'audio')?.codec, 'eac3');
  await stop(p);
});

test('a smaller version, made by the server', { timeout: 90_000 }, async (t) => {
  const p = player(t);
  const film = await named(jf, 'Northbound');
  await p.play(film.Id, { startTicks: 100 * TICKS });
  await plays(p, 100);
  p.playback.command({ type: 'quality', quality: 700_000 });
  await until(() => p.state.quality?.now?.height === 360);
  await plays(p, 101, 40_000);
  const converting = (await until(async () => (await dashboard())?.TranscodingInfo && true, 15_000).then(dashboard)).TranscodingInfo;
  assert.ok(converting.Height <= 360, `${converting.Width} × ${converting.Height}`);
  // It can go anywhere in that one as well.
  p.playback.command({ type: 'seek', to: 300 });
  await plays(p, 300, 40_000);
  p.playback.command({ type: 'quality', quality: 'original' });
  await until(() => !p.state.quality?.now);
  await plays(p, 301);
  await stop(p);
  await until(async () => !(await dashboard())?.TranscodingInfo, 15_000);
  assert.equal(p.count('error'), 0);
});

test('one episode after the other', { timeout: 90_000 }, async (t) => {
  const first = await named(jf, 'Fog Bank');
  const p = player(t);
  await p.play(first.Id, { startTicks: 310 * TICKS });
  await plays(p, 310);
  assert.equal(p.state.title, 'Harbor Lights');
  assert.equal(p.state.subtitle, 'S1 · E1 · Fog Bank');
  await until(() => p.state.prompt?.kind === 'next', 15_000);
  p.playback.command({ type: 'next' });
  await until(() => p.state.subtitle === 'S1 · E2 · Low Water', 20_000);
  await plays(p, 0);
  await stop(p);
  assert.equal((await jf.item(first.Id)).UserData?.Played, true, 'the first one counts as watched');
  assert.deepEqual(names((await jf.nextUp()).Items), ['Low Water']);
  assert.equal(p.count('error'), 0);
});

test('without a sign-in it says so', { timeout: 40_000 }, async (t) => {
  const p = playerWith(t, { ...jf.s, token: 'no' }, MPV, { deviceId: () => 'checks-nobody' });
  await assert.rejects(p.play((await named(jf, 'Northbound')).Id));
  assert.equal(p.onScreen, false);
});

test('the server it plays from', () => assert.match(real.version, /^1\d\./));
