// The examples are Android's too (core, WatchlistTest.kt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Item, UserData } from '../src/api/jellyfin';
import { isDone, isSaved, savedAs, savedAt, watchlist } from '../src/watchlist';
import examples from './examples/watchlist.json';

for (const x of examples)
  test(x.what, () => assert.deepEqual(watchlist(x.items as Item[], (x.watching ?? []) as Item[]).map((it) => it.Id), x.row));

const NOW = Date.parse('2027-01-01T08:00:10.400Z');

test('the number says when it was saved, to the second, and is what Jellyfin takes for “liked”', () => {
  assert.equal(savedAs(NOW, false), 7.179879041);
  assert.equal(savedAs(NOW, true), 8.179879041);
  for (const watched of [false, true]) {
    const r = savedAs(NOW, watched);
    assert.ok(r >= 6.5 && r <= 10);
    assert.equal(savedAt(r), Math.floor(NOW / 1000));
    assert.equal(savedAt(JSON.parse(JSON.stringify(r))), Math.floor(NOW / 1000));
    assert.ok(isSaved({ Rating: r, Played: watched }));
  }
  assert.deepEqual([undefined, null, 0, 5, 7, 7.5, 8, 9.18, 10].map(savedAt), [0, 0, 0, 0, 0, 0, 0, 0, 0]);
});

test('the server can forget what was watched more than a day ago, and nothing else', () => {
  const on = (d: UserData) => isDone(d, NOW);
  const Rating = savedAs(NOW - 10 * 24 * 3600e3, false);
  assert.ok(on({ Rating, Played: true, LastPlayedDate: '2026-12-31T07:00:00Z' }));
  assert.ok(!on({ Rating, Played: true, LastPlayedDate: '2026-12-31T09:00:00Z' }), 'it may have been a slip');
  assert.ok(!on({ Rating, Played: true }), 'a show may get new episodes');
  assert.ok(!on({ Rating, Played: false, LastPlayedDate: '2026-12-25T09:00:00Z' }));
  assert.ok(!on({ Rating: 10, Played: true, LastPlayedDate: '2026-12-25T09:00:00Z' }), 'another app’s');
  assert.ok(!on({ Rating: savedAs(NOW, true), Played: true, LastPlayedDate: '2026-12-25T09:00:00Z' }), 'to be watched again');
});
