import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BrowserWindow, Rectangle } from 'electron';
import { between, cubicBezier, glide, restingBounds } from '../electron/glide';
import { setStillness } from './support/electron';

const app: Rectangle = { x: 304, y: 62, width: 1440, height: 900 };
const film: Rectangle = { x: 304, y: 107, width: 1440, height: 810 };
/** A window that only has a place. */
const pretend = (at: Rectangle) => {
  const w = {
    at,
    moves: 0,
    getBounds: () => w.at,
    setBounds: (b: Rectangle) => {
      w.at = b;
      w.moves++;
    },
    isVisible: () => true,
    isDestroyed: () => false,
    isFullScreen: () => false,
  };
  return { w, win: w as unknown as BrowserWindow };
};
const there = (win: BrowserWindow, to: Rectangle) => new Promise<void>((ok) => glide(win, to, ok));
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

test('a window goes from one place to the other, and an edge that stays doesn’t tremble', () => {
  assert.deepEqual(between(app, film, 0), app);
  assert.deepEqual(between(app, film, 1), film);
  // Taller by an odd number, from the same top edge: only the lower one moves, and never back.
  const lower = { x: 304, y: 62, width: 1440, height: 1001 };
  let last = app.height;
  for (let k = 0; k <= 1; k += 0.01) {
    const now = between(app, lower, k);
    assert.equal(now.y, 62);
    assert.equal(now.width, 1440);
    assert.ok(now.height >= last);
    last = now.height;
  }
});

test('the curve is CSS’s', () => {
  const even = cubicBezier(0, 0, 1, 1);
  for (const t of [0, 0.2, 0.5, 0.9, 1]) assert.ok(Math.abs(even(t) - t) < 1e-5);
  // As a browser has it: half the time gone, `ease` is four fifths there.
  assert.ok(Math.abs(cubicBezier(0.25, 0.1, 0.25, 1)(0.5) - 0.8024) < 1e-3);
  const move = cubicBezier(0.3, 0, 0.1, 1);
  assert.ok(move(0) < 1e-6);
  assert.equal(move(1), 1);
});

test('the window glides there, and says where it’s going meanwhile', async () => {
  const { w, win } = pretend(app);
  const done = there(win, film);
  assert.deepEqual(restingBounds(win), film);
  await done;
  assert.deepEqual(w.at, film);
  assert.ok(w.moves > 5);
  assert.deepEqual(restingBounds(win), film);
});

test('a video closed while the window still takes its shape sends it back', async () => {
  const { w, win } = pretend(app);
  let arrived = false;
  glide(win, film, () => (arrived = true));
  await wait(100);
  await there(win, app);
  assert.deepEqual(w.at, app);
  assert.equal(arrived, false);
});

test('dragged on the way it arrives where it’s held; resized by hand it stays as it is', async () => {
  const dragged = pretend(app);
  const resized = pretend(app);
  const both = Promise.all([there(dragged.win, film), there(resized.win, film)]);
  await wait(80);
  dragged.w.at = { ...dragged.w.at, x: dragged.w.at.x + 40, y: dragged.w.at.y - 10 };
  resized.w.at = { ...resized.w.at, width: 1200 };
  await both;
  assert.deepEqual(dragged.w.at, { ...film, x: film.x + 40, y: film.y - 10 });
  assert.equal(resized.w.at.width, 1200);
});

test('with less movement asked for, it’s simply there', () => {
  const { w, win } = pretend(app);
  setStillness(true);
  glide(win, film);
  setStillness(false);
  assert.deepEqual(w.at, film);
  assert.equal(w.moves, 1);
});
