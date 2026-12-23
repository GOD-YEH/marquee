import assert from 'node:assert/strict';
import test from 'node:test';
import { bitrateOf, fileName, KeepingUp, LIMITS, limitOf, limitsFor, lower, QUALITIES, qualityName, startsWith, within } from '../electron/quality';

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

test('a connection that’s gone isn’t a slow one', () => {
  assert.equal(run('....----------', 90_000_000), undefined);
  assert.equal(run('....-----ww......', 90_000_000), undefined);
});
