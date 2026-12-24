// The lengths of what moves are written down three times: for the pages and the player's controls, for what the desktop
// app's windows do, and for Android. They're the same ones (docs/STANDARDS.md §2.6).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import * as windows from '../electron/motion';

const css = fs.readFileSync('src/motion.css', 'utf8');
const kotlin = fs.readFileSync('android/app/src/main/kotlin/io/github/godyeh/marquee/ui/theme/Tokens.kt', 'utf8');
const standards = fs.readFileSync('docs/STANDARDS.md', 'utf8');
const page = (name: string) => Math.round(parseFloat(css.match(new RegExp(`--t-${name}: ([\\d.]+)s;`))![1]) * 1000);
const android = (name: string) => Number(kotlin.match(new RegExp(`const val ${name} = (\\d+)`))![1]);

test('a length is the same one everywhere', () => {
  for (const name of ['press', 'fast', 'base', 'slow', 'screen', 'gap']) {
    assert.equal(android(name), page(name), `Android’s ${name}`);
    assert.match(standards, new RegExp(`\\| \`t-${name}\` \\| ${page(name)} ms \\|`), `${name} in the standards`);
  }
  assert.deepEqual([windows.T_FAST, windows.T_SLOW, windows.T_SCREEN], [page('fast'), page('slow'), page('screen')]);
});

test('the screen’s curve is the same spring everywhere', () => {
  // As far as it is after each part of its time, as motion.css lists it.
  const listed = css.match(/--ease-screen: linear\(([^)]+)\)/)![1].split(',').map(Number);
  const at = (t: number) => 1 - (1 + (t * 2 * Math.PI) / windows.SCREEN_RESPONSE) * Math.exp((-t * 2 * Math.PI) / windows.SCREEN_RESPONSE);
  listed.forEach((k, i) => {
    const is = at((i / (listed.length - 1)) * windows.T_SCREEN) / at(windows.T_SCREEN);
    assert.ok(Math.abs(is - k) < 0.002, `${i}: ${is.toFixed(4)}, and ${k} in motion.css`);
  });
  assert.equal(Number(kotlin.match(/2 \* PI\.toFloat\(\) \/ ([\d.]+)f \* screen/)![1]) * 1000, windows.SCREEN_RESPONSE);
});
