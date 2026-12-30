// The same rules as Android's (core, SegmentsTest.kt).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { segmentAt, segmentKey, segmentsFrom, skipLabel, skippedLabel, skipSummary, type Segment, type SkipPrefs } from '../electron/segments';
import summaries from './examples/skipping.json';

const recap: Segment = { type: 'Recap', start: 0, end: 30 };
const intro: Segment = { type: 'Intro', start: 30, end: 90 };
const credits: Segment = { type: 'Outro', start: 1200, end: 1295 };
const at = (t: number, o: { segs?: Segment[]; prefs?: SkipPrefs; next?: boolean; done?: Segment[]; length?: number } = {}) =>
  segmentAt(t, o.length ?? 1300, o.segs ?? [recap, intro, credits], o.prefs, o.next ?? true, new Set(o.done?.map(segmentKey)));

test('keeps the kinds it knows, in order', () => {
  const seg = (Type: string, from: number, to: number) => ({ Type, StartTicks: from * 1e7, EndTicks: to * 1e7 });
  assert.deepEqual(segmentsFrom([seg('Outro', 100, 120), seg('Unknown', 0, 10), seg('Intro', 5, 20), seg('Recap', 30, 30)]), [
    { type: 'Intro', start: 5, end: 20 },
    { type: 'Outro', start: 100, end: 120 },
  ]);
  assert.deepEqual(segmentsFrom(undefined), []);
  assert.equal(skipLabel('Outro'), 'Skip Credits');
  assert.equal(skippedLabel('Intro'), 'Skipped Intro');
});

test('what’s chosen, in a word', () => {
  assert.equal(skipSummary(undefined), 'Show Skip Button');
  for (const x of summaries) assert.equal(skipSummary(x.prefs as SkipPrefs), x.says, JSON.stringify(x.prefs));
});

test('shows the button until the last second', () => {
  assert.deepEqual(at(0), { kind: 'button', seg: recap });
  assert.deepEqual(at(30), { kind: 'button', seg: intro });
  assert.deepEqual(at(88.9), { kind: 'button', seg: intro });
  assert.deepEqual(at(89), { kind: 'none' });
  assert.deepEqual(at(600), { kind: 'none' });
});

test('skips by itself, but only once', () => {
  const prefs: SkipPrefs = { Intro: 'auto', Recap: 'off' };
  assert.deepEqual(at(10, { prefs }), { kind: 'none' });
  assert.deepEqual(at(40, { prefs }), { kind: 'auto', seg: intro });
  assert.deepEqual(at(40, { prefs, done: [intro] }), { kind: 'button', seg: intro });
});

test('credits up to the end mean the next episode', () => {
  const prefs: SkipPrefs = { Outro: 'auto' };
  assert.deepEqual(at(1210), { kind: 'next' });
  assert.deepEqual(at(1210, { next: false }), { kind: 'none' });
  assert.deepEqual(at(1210, { prefs }), { kind: 'auto-next', seg: credits });
  assert.deepEqual(at(1210, { prefs, done: [credits] }), { kind: 'next' });
  // With a scene after them they're skipped like any other part.
  const early: Segment = { type: 'Outro', start: 1100, end: 1200 };
  assert.deepEqual(at(1150, { segs: [early] }), { kind: 'button', seg: early });
});

test('without credits, Up Next comes in the last half minute', () => {
  assert.deepEqual(at(1269, { segs: [] }), { kind: 'none' });
  assert.deepEqual(at(1270, { segs: [] }), { kind: 'next' });
  assert.deepEqual(at(1270, { segs: [], next: false }), { kind: 'none' });
  assert.deepEqual(at(100, { segs: [], length: 120 }), { kind: 'none' }, 'a clip of two minutes has no room for it');
});
