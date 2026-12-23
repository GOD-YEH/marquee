import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blurColour } from '../src/blurhash';
import { pageTone } from '../src/tone';

// The same pages for the same artwork as on Android (core's ToneTest.kt).
test('a page takes a little of its artwork’s colour', () => {
  const pages: [[number, number, number], [number, number, number]][] = [
    [[150, 40, 30], [23, 11, 9]],
    [[30, 60, 160], [10, 14, 24]],
    [[40, 120, 60], [8, 17, 9]],
    [[220, 180, 120], [20, 13, 4]],
    [[90, 84, 96], [16, 13, 19]],
  ];
  for (const [art, page] of pages) assert.deepEqual(pageTone(art), page);
});

test('of a grey picture it takes none, however light', () => {
  for (const v of [0, 128, 255]) assert.deepEqual(pageTone([v, v, v]), [14, 14, 14]);
});

test('the average colour is in the BlurHash', () => {
  assert.deepEqual(blurColour('LEHV6nWB2yk8pyo0adR*.7kCMdnj'), [151, 150, 149]);
  assert.deepEqual(blurColour('00TI:j'), [255, 0, 0]);
  for (const none of [undefined, '', 'xx', 'not a hash']) assert.equal(blurColour(none), undefined);
});
