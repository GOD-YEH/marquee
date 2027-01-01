// Which episodes come by themselves, and which go. Android is held to the same examples (FollowingTest.kt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ahead, at, leftBehind, watchedOnes } from '../electron/following';
import type { DownloadEntry } from '../electron/types';
import examples from './examples/following.json';

for (const e of examples as any[])
  test(e.what, () => {
    assert.equal(at(e.last, e.next)?.Id ?? null, e.at);
    assert.deepEqual(ahead(e.from, e.skip), e.ahead);
  });

const entry = (id: string, o: Partial<DownloadEntry> = {}) =>
  ({ itemId: id, item: { Id: id, SeriesId: 'show' }, state: 'done', auto: true, played: false, positionTicks: 0, ...o }) as DownloadEntry;
const ids = (list: DownloadEntry[]) => list.map((e) => e.itemId);

test('those that have been watched go, once the server knows, and not while one is open', () => {
  const list = [entry('e1', { played: true }), entry('e2', { played: true, unsynced: true }), entry('e3', { played: true, auto: undefined }), entry('e4', { played: true, away: true }), entry('e5')];
  assert.deepEqual(ids(watchedOnes(list, undefined)), ['e1']);
  assert.deepEqual(ids(watchedOnes(list, 'e1')), []);
});

test('those left behind go once the ones in their place are here', () => {
  const list = [entry('e1'), entry('e2', { positionTicks: 5 }), entry('e3', { auto: undefined }), entry('e7'), entry('e8', { state: 'downloading' }), entry('x1', { item: { SeriesId: 'other' } })];
  assert.deepEqual(ids(leftBehind(list, 'show', ['e7', 'e8'], undefined)), [], 'one of them is still coming');
  list[4].state = 'done';
  assert.deepEqual(ids(leftBehind(list, 'show', ['e7', 'e8'], undefined)), ['e1'], 'not one that was begun, or that was asked for');
  assert.deepEqual(ids(leftBehind(list, 'show', ['e7', 'e8'], 'e1')), []);
  assert.deepEqual(ids(leftBehind(list, 'show', [], undefined)), [], 'nobody knows what comes next');
});
