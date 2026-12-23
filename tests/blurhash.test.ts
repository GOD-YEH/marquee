import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blurPixels } from '../src/blurhash';

test('draws the same as Android', () => {
  const px = blurPixels('LEHV6nWB2yk8pyo0adR*.7kCMdnj', 32, 18)!;
  assert.equal(px.length, 32 * 18 * 4);
  const at = (x: number, y: number) => [...px.slice((y * 32 + x) * 4, (y * 32 + x) * 4 + 4)];
  // The colours core's BlurHashTest.kt expects too.
  assert.deepEqual([at(0, 0), at(31, 0), at(16, 9), at(31, 17)], [[135, 164, 177, 255], [137, 166, 181, 255], [158, 125, 108, 255], [132, 142, 147, 255]]);
});

test('refuses what isn’t one', () => {
  for (const hash of ['', 'LEHV6nWB2yk8pyo0adR*.7kCMdn', 'LEHV6nWB2yk8pyo0adR*.7kCMd"j']) assert.equal(blurPixels(hash, 4, 4), undefined, hash);
  assert.ok(blurPixels('00TI:j', 4, 4));
});
