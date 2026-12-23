import assert from 'node:assert/strict';
import test from 'node:test';
import { cornerOf, inShape, shownAs, within } from '../electron/place';

/** A screen with the menu bar and the Dock. */
const area = { x: 0, y: 31, width: 2048, height: 1033 };

test('a window that fits stays where it is', () => {
  const b = { x: 304, y: 62, width: 1440, height: 900 };
  assert.deepEqual(within(b, area), b);
});

test('a window from a bigger screen gets all of itself onto this one', () => {
  assert.deepEqual(within({ x: 200, y: 100, width: 2400, height: 1300 }, { x: 0, y: 0, width: 1366, height: 728 }), { x: 0, y: 0, width: 1366, height: 728 });
  assert.deepEqual(within({ x: 900, y: 400, width: 1000, height: 700 }, { x: 0, y: 0, width: 1366, height: 728 }), { x: 366, y: 28, width: 1000, height: 700 });
  // The screen on the left of the main one.
  assert.deepEqual(within({ x: -2000, y: -50, width: 1000, height: 700 }, { x: -1440, y: 0, width: 1440, height: 875 }), { x: -1440, y: 0, width: 1000, height: 700 });
});

test('for a video the window keeps its width and its middle', () => {
  assert.deepEqual(inShape({ x: 304, y: 62, width: 1440, height: 900 }, 16 / 9, area), { x: 304, y: 107, width: 1440, height: 810 });
  assert.deepEqual(inShape({ x: 304, y: 62, width: 1440, height: 900 }, 2.4, area), { x: 304, y: 212, width: 1440, height: 600 });
});

test('a video taller than the screen gets a narrower window', () => {
  assert.deepEqual(inShape({ x: 304, y: 62, width: 1440, height: 900 }, 9 / 16, area), { x: 734, y: 31, width: 581, height: 1033 });
  assert.deepEqual(inShape({ x: 0, y: 31, width: 2048, height: 1033 }, 4 / 3, area), { x: 336, y: 31, width: 1377, height: 1033 });
});

test('a video’s window at the edge comes back onto the screen', () => {
  assert.deepEqual(inShape({ x: 1500, y: 700, width: 1000, height: 600 }, 16 / 9, area), { x: 1048, y: 501, width: 1000, height: 563 });
});

/** Whole points: the sums leave crumbs. */
const round = (o: object): unknown => JSON.parse(JSON.stringify(o), (_k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 || 0 : v));

test('a window in its picture’s shape shows all of the screen’s page, smaller', () => {
  const shown = shownAs({ x: 200, y: 161, width: 1120, height: 630 }, { x: 0, y: 0, width: 1920, height: 1080 }, 16 / 9);
  assert.deepEqual(round(shown!), { clip: { x: 0, y: 0, width: 1920, height: 1080 }, scale: 0.583, at: { x: 200, y: 289 } });
});

test('a wide film’s window leaves out the black above and below it on the screen', () => {
  // A notebook’s screen, and a second one to the right of it.
  const shown = shownAs({ x: 1512 + 100, y: 200, width: 1200, height: 500 }, { x: 1512, y: 0, width: 1500, height: 1000 }, 2.4);
  assert.deepEqual(round(shown!), { clip: { x: 0, y: 187.5, width: 1500, height: 625 }, scale: 0.8, at: { x: 100, y: 300 } });
});

test('a window that shows more around its picture than the screen has can’t be shown by it', () => {
  assert.equal(shownAs({ x: 200, y: 120, width: 1100, height: 700 }, { x: 0, y: 0, width: 1920, height: 1080 }, 16 / 9), null);
  assert.equal(shownAs({ x: 200, y: 120, width: 1100, height: 400 }, { x: 0, y: 0, width: 1920, height: 1080 }, 16 / 9), null);
});

test('a page without a video keeps to the upper left corner, in its own size', () => {
  const shown = cornerOf({ x: 200, y: 120, width: 1100, height: 700 }, { x: 0, y: 0, width: 1920, height: 1080 });
  // AppKit counts up from the bottom: 380 of the page are below what shows, and the window's lower edge is 260 up.
  assert.deepEqual(shown, { clip: { x: 0, y: 380, width: 1100, height: 700 }, scale: 1, at: { x: 200, y: 260 } });
  assert.deepEqual(cornerOf({ x: 1512, y: 0, width: 1500, height: 1000 }, { x: 1512, y: 0, width: 1500, height: 1000 }), { clip: { x: 0, y: 0, width: 1500, height: 1000 }, scale: 1, at: { x: 0, y: 0 } });
});
