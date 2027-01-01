// The examples are Android's too (core, SaidTest.kt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isOver, saidIn, saidUntil } from '../electron/said';
import type { StreamInfo } from '../electron/tracks';
import examples from './examples/said.json';

for (const x of examples.until as { what: string; from: number; to: number; before?: number; until?: number }[]) test(x.what, () => assert.equal(saidUntil(x.from, x.to, x.before), x.until));

for (const x of examples.track as { what: string; streams: StreamInfo[]; audio?: number; sub?: number; index?: number }[])
  test(x.what, () => assert.equal(saidIn(x.streams, x.audio, x.sub, () => true), x.index));

test('only what can be here at once', () => {
  const streams = [{ Index: 1, Type: 'Audio', Language: 'eng' }, { Index: 2, Type: 'Subtitle', Language: 'eng', Codec: 'pgssub' }];
  assert.equal(saidIn(streams, 1, -1, () => true), 2);
  assert.equal(saidIn(streams, 1, -1, () => false), undefined);
});

test('it goes once the part is over, or the video has gone somewhere else', () => {
  assert.deepEqual([90, 100, 101.9, 102.1, 70, 60].map((at) => isOver(at, 100)), [false, false, false, true, false, true]);
});
