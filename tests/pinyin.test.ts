// The same examples as Android's (core, PinyinTest.kt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import list from '../shared/pinyin.txt?raw';
import { Chinese } from '../src/pinyin';
import examples from './examples/pinyin.json';

const chinese = new Chinese(list);

test('a title in Chinese is found by how it’s said, and in the other characters', () => {
  const titles = examples.titles.flatMap((name) => chinese.named(name, [name]) ?? []);
  for (const { typed, finds } of examples.searches) assert.deepEqual(chinese.find(typed, titles), finds, typed);
});

test('by its original name too, and only what has one in Chinese takes part', () => {
  const titles = [chinese.named('a', ['Crouching Tiger, Hidden Dragon', '臥虎藏龍'])!];
  assert.deepEqual(chinese.find('wohu', titles), ['a']);
  assert.equal(chinese.named('b', ['Her', '']), undefined);
});

test('twenty thousand titles take no time worth mentioning', () => {
  const titles = Array.from({ length: 20_000 }, (_, n) => chinese.named(String(n), [`${examples.titles[n % 15]} ${n}`])!);
  const began = performance.now();
  assert.equal(chinese.find('changjinhu', titles).length, 20);
  assert.ok(performance.now() - began < 400, `${performance.now() - began} ms`);
});
