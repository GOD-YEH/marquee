import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearest, slips } from '../src/near';
import examples from './examples/near.json';

test('what was probably meant, when nothing has what was typed in it', () => {
  const titles = examples.titles.map((name) => ({ id: name, names: [name] }));
  for (const { typed, finds } of examples.searches) assert.deepEqual(nearest(typed, titles), finds, typed);
});

test('a title is found by its original name too', () => {
  assert.deepEqual(nearest('sen to chihro', [{ id: 'a', names: ['Spirited Away', 'Sen to Chihiro no Kamikakushi'] }]), ['a']);
});

test('slips are counted against the beginning', () => {
  assert.deepEqual([slips('abcd', 'abcdefgh'), slips('abdc', 'abcdefgh'), slips('abxd', 'abcd'), slips('acd', 'abcd'), slips('abbcd', 'abcd'), slips('abc', '')], [0, 1, 1, 1, 1, 3]);
});
