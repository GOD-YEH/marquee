// The statistics' line about the picture. The same examples as Android's (core, FormatTest.kt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pictureLine, rangeName } from '../electron/names';
import examples from './examples/picture.json';

test('the picture’s line says how many frames a second and which HDR, and what it was made from', () => {
  for (const x of examples) {
    const v = { Codec: x.codec, Width: x.file[0], Height: x.file[1], RealFrameRate: x.fps, VideoRange: x.range, VideoRangeType: x.type };
    assert.equal(pictureLine(x.size ?? undefined, v, x.made), x.says, x.why);
  }
  assert.equal(pictureLine(undefined, undefined, false), 'None');
});

test('a player that knows better goes first, and a broken Dolby Vision is what’s under it', () => {
  const v = { Codec: 'hevc', Width: 3840, Height: 2160, RealFrameRate: 50, VideoRange: 'HDR', VideoRangeType: 'HDR10' };
  assert.equal(pictureLine('3840×2160', v, false, { fps: 25, range: '' }), '3840×2160 · HEVC · 25 fps');
  assert.equal(rangeName({ VideoRange: 'HDR', VideoRangeType: 'DOVIInvalid' }), 'HDR');
});
