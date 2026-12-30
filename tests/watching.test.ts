// The examples are Android's too (core, WatchingTest.kt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Item } from '../src/api/jellyfin';
import { continueWatching, removal, toAsk, withRemoval } from '../src/watching';
import examples from './examples/watching.json';

type Lists = { resume?: unknown[]; nextUp?: unknown[] };
const lists = (x: Lists) => [x.resume ?? [], x.nextUp ?? []] as [Item[], Item[]];
const ids = (row: Item[]) => row.map((it) => it.Id);

for (const x of examples)
  test(x.what, () => {
    const [resume, nextUp] = lists(x);
    let removed: string[] = x.removed ?? [];
    for (const id of x.takeOut ?? []) removed = withRemoval(removed, removal([...resume, ...nextUp].find((it) => it.Id === id)!, resume, nextUp));
    assert.deepEqual(removed, x.kept ?? []);
    assert.deepEqual(ids(continueWatching(resume, nextUp, removed)), x.row);
    for (const l of x.later ?? []) assert.deepEqual(ids(continueWatching(...lists(l), removed)), l.row, `when ${l.when}`);
  });

test('the row stays as long without what was taken out', () => {
  const films = Array.from({ length: 24 }, (_, i) => ({ Id: `f${i}` }) as Item);
  assert.equal(continueWatching(films, [], []).length, 16);
  const removed = films.slice(0, 8).map((it) => removal(it, films, []));
  assert.equal(toAsk(removed), 24);
  assert.deepEqual(ids(continueWatching(films, [], removed)), ids(films.slice(8)));
  assert.deepEqual([undefined, 1, 9, 17, 300].map((n) => toAsk(n ? Array(n).fill('') : undefined)), [16, 24, 32, 40, 40]);
});

test('what was taken out longest ago is forgotten', () => {
  let removed: string[] = [];
  for (let i = 0; i < 305; i++) removed = withRemoval(removed, `f${i}||`);
  assert.deepEqual([removed.length, removed[0], removed.at(-1)], [300, 'f5||', 'f304||']);
});
