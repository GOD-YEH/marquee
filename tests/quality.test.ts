import assert from 'node:assert/strict';
import fs from 'node:fs';
import test, { type TestContext } from 'node:test';
import {
  bitrateOf, comingDown, fileName, KeepingUp, type Limit, LIMITS, type Look, limitOf, limitsFor, lower, NOT_CONVERTED, QUALITIES, type Quality, QualityKeeper, qualityName, startsWith, within,
} from '../electron/quality';

/** A Jellyfin media source with a picture that large. */
const file = (Bitrate: number | undefined, Width?: number, Height?: number, Codec = 'hevc') => ({ Bitrate, MediaStreams: [{ Type: 'Video', Width, Height, Codec }] });
const names = (source: unknown) => limitsFor(source).map((l) => qualityName(l.bitrate));

test('says what there is to choose from', () => {
  assert.deepEqual(QUALITIES.map(qualityName), ['Auto', 'Original', '4K · 40 Mbps', '1080p · 20 Mbps', '1080p · 10 Mbps', '720p · 4 Mbps', '480p · 1.5 Mbps', '360p · 0.7 Mbps']);
});

test('offers only what’s smaller than the file', () => {
  assert.deepEqual(names(file(62_000_000, 3840, 1606)), ['4K · 40 Mbps', '1080p · 20 Mbps', '1080p · 10 Mbps', '720p · 4 Mbps', '480p · 1.5 Mbps', '360p · 0.7 Mbps']);
  // Not 4K for a 1080p file, however much it takes.
  assert.deepEqual(names(file(45_000_000, 1920, 800)), ['1080p · 20 Mbps', '1080p · 10 Mbps', '720p · 4 Mbps', '480p · 1.5 Mbps', '360p · 0.7 Mbps']);
  assert.deepEqual(names(file(8_000_000, 1440, 1080)), ['720p · 4 Mbps', '480p · 1.5 Mbps', '360p · 0.7 Mbps']);
  assert.deepEqual(names(file(6_000_000, 720, 480)), ['480p · 1.5 Mbps', '360p · 0.7 Mbps']);
  assert.deepEqual(names(file(500_000, 640, 360)), []);
});

test('a file nothing is known about may be anything', () => {
  assert.equal(limitsFor({}).length, LIMITS.length);
  assert.equal(limitsFor(undefined).length, LIMITS.length);
  assert.equal(fileName({}), '');
});

test('works out what a file takes when the server doesn’t say', () => {
  assert.equal(bitrateOf({ Bitrate: 5_000_000 }), 5_000_000);
  assert.equal(bitrateOf({ Size: 4_500_000_000, RunTimeTicks: 7200 * 10_000_000 }), 5_000_000);
  assert.equal(bitrateOf({ Size: 4_500_000_000 }), undefined);
});

test('names the file', () => {
  assert.equal(fileName(file(52_400_000, 3840, 1606)), '4K HEVC · 52 Mbps');
  assert.equal(fileName(file(1_540_000, 720, 576, 'mpeg2video')), 'SD MPEG-2 · 1.5 Mbps');
});

test('a limit from another version counts as the next smaller one', () => {
  assert.equal(limitOf(10_000_000)?.height, 1080);
  assert.equal(limitOf(8_000_000)?.bitrate, 4_000_000);
  assert.equal(limitOf(100_000)?.bitrate, 700_000);
  assert.equal(limitOf('auto'), undefined);
  assert.equal(limitOf('original'), undefined);
  assert.equal(limitOf(undefined), undefined);
});

test('tells the server what to keep to', () => {
  const profile = { Name: 'x', MaxStreamingBitrate: 120_000_000, CodecProfiles: [{ Type: 'Video', Codec: 'h264' }] };
  assert.equal(within(profile, undefined), profile);
  const p = within(profile, limitOf(4_000_000));
  assert.equal(p.MaxStreamingBitrate, 4_000_000);
  assert.equal(p.CodecProfiles.length, 2);
  assert.deepEqual((p.CodecProfiles[1] as any).Conditions.map((c: any) => [c.Property, c.Condition, c.Value]), [['Width', 'LessThanEqual', '1280'], ['Height', 'LessThanEqual', '720']]);
  // The profile itself is shared.
  assert.equal(profile.CodecProfiles.length, 1);
});

test('Auto comes down to what fits, and to less than now in any case', () => {
  const all = limitsFor(file(62_000_000, 3840, 2160));
  assert.equal(lower(all, 62_000_000, 30_000_000)?.bitrate, 20_000_000);
  assert.equal(lower(all, 62_000_000, 11_000_000)?.bitrate, 4_000_000);
  // A little more than it takes is enough.
  assert.equal(lower(all, 62_000_000, 12_000_000)?.bitrate, 10_000_000);
  // The connection is fast enough, but the server isn't: the next one down.
  assert.equal(lower(all, 10_000_000, 90_000_000)?.bitrate, 4_000_000);
  assert.equal(lower(all, 62_000_000, 50_000)?.bitrate, 700_000);
  assert.equal(lower(all, 700_000, 50_000), undefined);
});

test('Auto starts with the file, unless the connection is known to be too slow for it', () => {
  const film = file(25_000_000, 1920, 1080);
  assert.equal(startsWith(film, undefined), undefined);
  assert.equal(startsWith(film, 40_000_000), undefined);
  assert.equal(startsWith(film, 26_000_000)?.bitrate, 20_000_000);
  assert.equal(startsWith(film, 6_000_000)?.bitrate, 4_000_000);
  assert.equal(startsWith({}, 6_000_000), undefined);
});

/** Runs seconds: '.' it plays, 'w' it waits while something comes, '-' it waits and nothing comes, 'j' it's moved elsewhere. The film takes 8 Mbit/s. */
function run(what: string, came: number) {
  const k = new KeepingUp();
  let second = 0;
  for (const c of what) {
    if (c === 'j') k.jumped();
    else {
      second++;
      const speed = k.tick(c !== '.', c === '-' ? 0 : came, 8_000_000);
      if (speed !== undefined) return [second, speed];
    }
  }
  return undefined;
}

test('a connection that brings too little is too slow at the first wait', () => {
  assert.deepEqual(run('......w', 5_000_000), [7, 5_000_000]);
  // Not before it has been looked at for a few seconds.
  assert.deepEqual(run('.www', 5_000_000), [4, 5_000_000]);
  assert.equal(run('............', 5_000_000), undefined);
});

test('one that brings enough, and still keeps the video waiting, needs more than that', () => {
  assert.equal(run('....ww.....www', 90_000_000), undefined);
  assert.deepEqual(run('....ww.....wwww', 90_000_000), [15, 90_000_000]);
  // Not when the waits are far apart.
  assert.equal(run(`....www${'.'.repeat(60)}www`, 90_000_000), undefined);
});

test('waiting after a jump doesn’t count', () => {
  // As a server takes some seconds to convert from another place.
  assert.equal(run('wwwwww....jwwwww...jwwwwww...', 5_000_000), undefined);
  // But once it has gone on, and waits again.
  assert.deepEqual(run('.....jwww.w', 5_000_000), [10, 5_000_000]);
  // And not for ever.
  assert.deepEqual(run(`..j${'w'.repeat(20)}`, 5_000_000), [13, 5_000_000]);
});

test('a server that takes a while to begin isn’t a slow connection', () => {
  assert.equal(run('j-----....w', 9_000_000), undefined);
  // And one that is slow is only as slow as it is.
  assert.deepEqual(run('j-----....w', 6_000_000), [10, 6_000_000]);
});

test('of a video that comes in pieces, the best second says how fast the connection is', () => {
  // While it waits for the next piece hardly anything seems to come.
  const second = (k: KeepingUp, came: number, least: boolean) => k.tick(true, came * 1e6, 4e6, least);
  for (const least of [true, false]) {
    const k = new KeepingUp();
    k.tick(false, 1.8e6, 4e6, least);
    const said = [1.8, 1.8, 4.6].map((came) => second(k, came, least));
    assert.deepEqual(said, least ? [undefined, undefined, undefined] : [undefined, undefined, 2.5e6]);
  }
  // It's slow all the same when the best isn't enough.
  const k = new KeepingUp();
  k.tick(false, 1.8e6, 4e6, true);
  assert.deepEqual([1.8, 1.8, 2.6].map((came) => second(k, came, true)), [undefined, undefined, 2.6e6]);
});

test('a connection that’s gone isn’t a slow one', () => {
  assert.equal(run('....----------', 90_000_000), undefined);
  assert.equal(run('....-----ww......', 90_000_000), undefined);
});

// ---------- What a player keeps ----------

const FILM = file(25_000_000, 1920, 1080);
const MINUTE = 60_000;

function keeper(t: TestContext, standing?: Quality) {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const k = new QualityKeeper(() => standing);
  /** Four seconds that go well, and one that doesn’t (it's `last`), with `came` bits in each. */
  const slow = (came: number, limit?: Limit, last: Partial<Look> = {}) => {
    const look = { passed: 1, played: 1, rate: 1, ahead: 2, waited: false, came };
    for (let i = 0; i < 4; i++) assert.equal(k.second('home', FILM, limit, look), undefined);
    return k.second('home', FILM, limit, { ...look, played: 0.4, waited: true, ...last });
  };
  return { k, slow };
}

test('Auto knows a slow connection for a while', (t) => {
  const { k, slow } = keeper(t);
  assert.equal(k.limitFor('home', FILM), undefined);
  assert.equal(slow(6e6)?.bitrate, 4_000_000);
  // The next video starts there, on that connection only.
  assert.equal(k.limitFor('home', FILM)?.bitrate, 4_000_000);
  assert.equal(k.limitFor('elsewhere', FILM), undefined);
  // Not a file that fits.
  assert.equal(k.limitFor('home', file(3_000_000, 1920, 1080)), undefined);
  t.mock.timers.tick(31 * MINUTE);
  assert.equal(k.limitFor('home', FILM), undefined);
});

test('Auto goes up again where it has to load anyway', (t) => {
  const { k, slow } = keeper(t);
  const at = slow(6e6)!;
  assert.equal(k.better('home', FILM, at), undefined);
  k.brings(14e6);
  assert.equal(k.better('home', FILM, at)?.limit?.bitrate, 10_000_000);
  k.brings(90e6);
  assert.deepEqual(k.better('home', FILM, at), { limit: undefined });
  // What came in is less than it could have been.
  k.brings(5e6, true);
  assert.deepEqual(k.better('home', FILM, at), { limit: undefined });
});

test('a video stands still when it plays less than half of what it should', (t) => {
  const { slow } = keeper(t);
  assert.equal(slow(6e6, undefined, { played: 0.6 }), undefined);
  assert.equal(slow(6e6, undefined, { passed: 2, played: 1.2 }), undefined);
  assert.equal(slow(6e6, undefined, { played: 0.9, rate: 2 })?.bitrate, 4_000_000);
});

test('with plenty loaded it isn’t the connection that a video stands still for', (t) => {
  const { k, slow } = keeper(t);
  // Someone paused it for a moment: what came in is only as much as it took, because no more was needed.
  assert.equal(slow(20e6, undefined, { ahead: 45 }), undefined);
  assert.equal(k.limitFor('home', FILM), undefined);
  // At twice the speed that lasts half as long.
  assert.equal(slow(6e6, undefined, { played: 0.4, rate: 2, ahead: 5 })?.bitrate, 4_000_000);
});

test('a computer that’s slow with the picture isn’t a slow connection', (t) => {
  const { slow } = keeper(t);
  // It draws the first pictures of another stream one at a time. mpv knows that it doesn't wait for more of it.
  assert.equal(slow(3e6, LIMITS[3], { played: 0.1, waited: false }), undefined);
  // A browser says that it does, but there are a few seconds loaded.
  assert.equal(slow(3e6, LIMITS[3], { played: 0.1, ahead: 3.6 }), undefined);
  // It didn't answer for a while, and then twice at once.
  assert.equal(slow(6e6, undefined, { passed: 0.01, played: 0 }), undefined);
});

test('what happened while the computer slept says nothing', (t) => {
  const { k, slow } = keeper(t);
  assert.equal(slow(6e6, undefined, { passed: 3600, played: 1 }), undefined);
  assert.equal(k.limitFor('home', FILM), undefined);
});

test('nothing is kept of a connection that’s fast enough', (t) => {
  const { k } = keeper(t);
  k.brings(1e6);
  assert.equal(k.limitFor('home', FILM), undefined);
});

test('a choice stays what it is', (t) => {
  const { k, slow } = keeper(t, 10_000_000);
  assert.equal(k.limitFor('home', FILM)?.bitrate, 10_000_000);
  assert.equal(slow(2e6, LIMITS[2]), undefined);
  assert.equal(k.better('home', FILM, LIMITS[2]!), undefined);
  k.picked = 'original';
  assert.equal(k.limitFor('home', FILM), undefined);
  assert.equal(slow(2e6), undefined);
  assert.deepEqual(k.better('home', FILM, LIMITS[2]!), { limit: undefined });
});

test('says what the sheet shows', (t) => {
  const { k } = keeper(t);
  assert.deepEqual(k.state(FILM, undefined), { chosen: 'auto', now: undefined, limits: LIMITS.slice(1), file: '1080p HEVC · 25 Mbps' });
  assert.equal(k.state(FILM, LIMITS[3])?.now, LIMITS[3]);
  k.picked = 4_000_000;
  assert.equal(k.state(FILM, LIMITS[3])?.chosen, 4_000_000);
  // It couldn’t be had, or the file takes less: it plays as it is.
  assert.equal(k.state(FILM, undefined)?.chosen, 'original');
  assert.equal(k.state(file(500_000, 640, 360), undefined), undefined);
  assert.ok(k.state({}, undefined));
});

test('Android goes by the same numbers and words', () => {
  const kotlin = fs.readFileSync('android/core/src/main/kotlin/io/github/godyeh/marquee/core/Quality.kt', 'utf8');
  const here = fs.readFileSync('electron/quality.ts', 'utf8');
  const number = (s: string) => Number(s.replaceAll('_', ''));
  const limits = [...kotlin.matchAll(/^    Limit\(([\d_]+), (\d+), (\d+)\)/gm)].map(([, bitrate, width, height]) => ({ bitrate: number(bitrate!), width: Number(width), height: Number(height) }));
  assert.deepEqual(limits, LIMITS);
  const [there, ours] = [(name: string) => kotlin.match(new RegExp(`const val ${name} = ([\\d._ *]+)`))![1]!.trim(), (name: string) => here.match(new RegExp(`const ${name} = ([^;]+);`))![1]!];
  for (const name of ['SHARE', 'SURE', 'SETTLING', 'BLIND', 'BUSY', 'LOADED', 'PACE_MS']) assert.equal(there(name), ours(name), name);
  assert.equal(`{ most: ${there('DRY_MOST')}, within: ${there('DRY_WITHIN')} }`, ours('DRY'));
  assert.ok(kotlin.includes(`"${NOT_CONVERTED}"`));
  assert.ok(kotlin.includes(comingDown(LIMITS[3]!).replace('720p', '${to.name}')), 'the note when Auto comes down');
});
