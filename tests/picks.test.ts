// The examples are Android's too (core, PicksTest.kt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Item } from '../src/api/jellyfin';
import { around, choose, RANDOM, remember } from '../src/picks';
import examples from './examples/picks.json';

const titles = (ids: string[] = []) => ids.map((Id) => ({ Id }) as Item);
const ids = (picks: Item[]) => picks.map((x) => x.Id);

for (const x of examples as { what: string; random: string[]; before?: string[]; picks?: string[]; showing?: string; up: string[]; remembered: string[] }[])
  test(x.what, () => {
    const up = around(titles(x.picks), x.showing ? titles([x.showing])[0] : undefined, choose(titles(x.random), x.before ?? []));
    assert.deepEqual(ids(up), x.up);
    assert.deepEqual(remember(x.before ?? [], up), x.remembered);
  });

test('what was up the longest ago is forgotten', () => {
  let before: string[] = [];
  for (let i = 0; i < 70; i++) before = remember(before, titles([`t${i}`]));
  assert.deepEqual([before.length, before[0], before.at(-1)], [60, 't10', 't69']);
});

test('none is up twice in a row', () => {
  // A library of 60, of which the server sends 24 in random order, as often as Home is come back to in an evening.
  const all = titles(Array.from({ length: 60 }, (_, i) => `t${i}`));
  const order = new Map(all.map((x) => [x.Id, 0]));
  const random = () => (all.forEach((x) => order.set(x.Id, Math.random())), [...all].sort((a, b) => order.get(a.Id)! - order.get(b.Id)!).slice(0, RANDOM.limit));
  let before: string[] = [];
  let up: Item[] = [];
  for (let i = 0; i < 40; i++) {
    const last = up;
    up = choose(random(), before);
    assert.equal(up.length, 6);
    assert.ok(!up.some((x) => last.includes(x)), 'none of those from just before');
    before = remember(before, up);
  }
});

test('nothing is said about what was watched', () => assert.ok(!Object.keys(RANDOM).some((k) => /played/i.test(k))));
