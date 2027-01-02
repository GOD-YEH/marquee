import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audioChoice, keptUnder, langKey, pickAudio, pickSub, placeInFile, propsFor, standIn, subChoice, trackAfter, withChoice, type TrackMemory } from '../electron/tracks';
import type { TrackInfo } from '../electron/types';

const episode = [
  { Index: 0, Type: 'Video' },
  { Index: 1, Type: 'Audio', Language: 'eng', Title: 'English 5.1' },
  { Index: 2, Type: 'Audio', Language: 'jpn', Title: 'Japanese' },
  { Index: 3, Type: 'Audio', Language: 'jpn', Title: 'Commentary' },
  { Index: 4, Type: 'Subtitle', Language: 'eng', Title: 'Signs & Songs', Codec: 'ass', IsForced: true },
  { Index: 5, Type: 'Subtitle', Language: 'eng', Title: 'Full', Codec: 'ass' },
  { Index: 6, Type: 'Subtitle', Language: 'chi', Codec: 'subrip' },
];
// The same tracks in another order, with the languages written another way.
const nextOne = [
  { Index: 0, Type: 'Video' },
  { Index: 1, Type: 'Audio', Language: 'ja', Title: 'Commentary' },
  { Index: 2, Type: 'Audio', Language: 'ja', Title: 'Japanese' },
  { Index: 3, Type: 'Audio', Language: 'en' },
  { Index: 7, Type: 'Subtitle', Language: 'en', Title: 'Full', Codec: 'subrip' },
  { Index: 8, Type: 'Subtitle', Language: 'en', Title: 'Signs', Codec: 'ass', IsForced: true },
  { Index: 9, Type: 'Subtitle', Language: 'zho', Codec: 'ass' },
];

test('the next episode gets the same kind of sound', () => {
  assert.deepEqual(audioChoice(episode, 2), { lang: 'jpn', title: 'Japanese' });
  assert.equal(pickAudio(nextOne, audioChoice(episode, 2)), 2, 'the same title goes before the first of the language');
  assert.equal(pickAudio(nextOne, audioChoice(episode, 1)), 3);
  assert.equal(pickAudio(nextOne, { lang: 'kor' }), undefined, 'the server chooses when it has none');
  assert.equal(pickAudio(nextOne, undefined), undefined);
  // Tracks whose language nobody wrote down match each other.
  assert.equal(pickAudio([{ Index: 4, Type: 'Audio' }], audioChoice([{ Index: 1, Type: 'Audio', Language: 'und' }], 1)), 4);
});

test('the next episode gets the same kind of subtitles', () => {
  assert.equal(pickSub(nextOne, subChoice(episode, 5)), 7, 'the full ones, not the forced ones');
  assert.equal(pickSub(nextOne, subChoice(episode, 4)), 8, 'forced ones stay forced');
  assert.equal(pickSub(nextOne, subChoice(episode, 6)), 9);
  assert.deepEqual(subChoice(episode, -1), { off: true });
  assert.equal(pickSub(nextOne, { off: true }), -1, 'off stays off');
  assert.equal(pickSub(nextOne, { lang: 'fre' }), undefined);
  assert.equal(subChoice(episode, 99), undefined);
});

test('one language has several codes', () => {
  assert.equal(langKey('ger'), langKey('deu'));
  assert.equal(langKey('en-US'), 'eng');
  assert.equal(langKey('PT_BR'), 'por');
  assert.equal(langKey('und'), '');
  assert.equal(langKey(undefined), '');
});

test('a choice is added to what a show already has, and the oldest shows are forgotten', () => {
  let all = withChoice(undefined, 'a', { audio: { lang: 'jpn' } }, 1000);
  all = withChoice(all, 'a', { sub: { off: true } }, 2000);
  assert.deepEqual(all, { a: { audio: { lang: 'jpn' }, sub: { off: true }, at: 2000 } });

  let some: Record<string, TrackMemory> = {};
  for (const [n, id] of ['one', 'two', 'three', 'four'].entries()) some = withChoice(some, id, { sub: { off: true } }, n, 3);
  assert.deepEqual(Object.keys(some).sort(), ['four', 'three', 'two']);
  some = withChoice(some, 'two', { audio: { lang: 'eng' } }, 10, 3);
  some = withChoice(some, 'five', { audio: { lang: 'eng' } }, 11, 3);
  assert.deepEqual(Object.keys(some).sort(), ['five', 'four', 'two'], 'one that changed counts as new');
});

test('how large and how high subtitles are stays with the movie or show it was set in', () => {
  const [film, episode, next] = [{ Id: 'm', Type: 'Movie' }, { Id: 'e1', Type: 'Episode', SeriesId: 's' }, { Id: 'e2', Type: 'Episode', SeriesId: 's' }];
  let all = withChoice(undefined, keptUnder(film), { look: { 'sub-scale': 1.4 } }, 1);
  all = withChoice(all, keptUnder(film), { look: { 'sub-pos': 90 } }, 2);
  // A size that was kept for everything, by a version before this, is for nothing now.
  const taste = { 'sub-color': '#FFE14D', 'sub-scale': 1.8 };
  const size = (item: typeof film) => [propsFor(taste, all[keptUnder(item)])].map((p) => [p['sub-scale'], p['sub-pos'], p['sub-color']])[0];
  assert.deepEqual(size(film), [1.4, 90, '#FFE14D']);
  assert.deepEqual(size(episode), [1, 100, '#FFE14D']);
  all = withChoice(all, keptUnder(episode), { look: { 'sub-scale': 0.8 } }, 3);
  assert.deepEqual([size(next), size(film)], [[0.8, 100, '#FFE14D'], [1.4, 90, '#FFE14D']]);
  // Back as usual, there's nothing to keep.
  all = withChoice(all, 'm', { look: { 'sub-scale': 1, 'sub-pos': 100 } }, 4);
  assert.deepEqual(all, { s: { look: { 'sub-scale': 0.8 }, at: 3 } });
  assert.deepEqual(withChoice(all, 's', { sub: { off: true } }, 5).s, { look: { 'sub-scale': 0.8 }, sub: { off: true }, at: 5 });
});

test('another track stands in for sound that can’t be played', () => {
  const tracks = [
    { Index: 1, Type: 'Audio', Language: 'eng', Codec: 'truehd', Channels: 8 },
    { Index: 2, Type: 'Audio', Language: 'eng', Codec: 'aac', Channels: 2 },
    { Index: 3, Type: 'Audio', Language: 'eng', Codec: 'aac', Channels: 6 },
    { Index: 4, Type: 'Audio', Language: 'eng', Codec: 'aac', Channels: 6, Title: 'Director’s Commentary' },
    { Index: 5, Type: 'Audio', Language: 'jpn', Codec: 'aac', Channels: 6 },
  ];
  const aac = (t: { Codec: string }) => t.Codec === 'aac';
  assert.equal(standIn(tracks, 1, aac), 3, 'the same language, with the most channels');
  assert.equal(standIn(tracks.filter((t) => t.Index !== 2 && t.Index !== 3), 1, aac), undefined, 'nobody wants the commentary instead');
  assert.equal(standIn(tracks, 9, aac), undefined);
  assert.equal(standIn(tracks, undefined, aac), undefined);
});

test('finds a track among those a player took from the file', () => {
  const tracks = [
    { Index: 1, Type: 'Audio', Language: 'jpn' },
    { Index: 2, Type: 'Audio', Language: 'eng' },
  ];
  assert.equal(placeInFile([{ language: 'ja' }, { language: 'en' }], tracks, 2), 1);
  assert.equal(placeInFile([{}, {}], tracks, 1), 0, 'as many as expected: by their order');
  // One is missing. The language tells which one that is.
  assert.equal(placeInFile([{ language: 'en' }], tracks, 2), 0);
  assert.equal(placeInFile([{ language: 'en' }], tracks, 1), -1);
  assert.equal(placeInFile([{ language: 'en' }, { language: 'en' }, { language: 'ja' }], tracks, 2), -1, 'two could be meant');
  assert.equal(placeInFile([{ language: 'en' }], tracks, 7), -1);
});

test('the keys go through the tracks in turn', () => {
  const list = (type: 'audio' | 'sub', ...ids: number[]) => ids.map((id) => ({ id, type }) as TrackInfo);
  assert.deepEqual([1, 2, 3].map((id) => trackAfter(list('audio', 1, 2, 3), id)), [2, 3, 1]);
  assert.equal(trackAfter(list('audio', 1), 1), undefined, 'one track is nothing to change');
  assert.deepEqual([-1, 4, 5, undefined].map((id) => trackAfter(list('sub', 4, 5), id)), [4, 5, -1, 4], 'subtitles go through off');
  assert.equal(trackAfter([], 1), undefined);
});
