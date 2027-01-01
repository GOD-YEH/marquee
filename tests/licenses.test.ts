// Everything that ships inside Marquee has its license in notices/LICENSES.txt (npm run licenses).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const file = (name: string) => fs.readFileSync(name, 'utf8');

test('every package that ships has its license', () => {
  const { dependencies } = JSON.parse(file('package.json')) as { dependencies: Record<string, string> };
  const named = [...file('notices/LICENSES.txt').matchAll(/^={80}\n(.+)\n={80}$/gm)].flatMap((m) => m[1].split(', '));
  for (const name of [...Object.keys(dependencies), 'electron', 'electron-updater', 'hls.js', 'jassub', 'react', 'react-dom'])
    assert.ok(named.includes(name), `${name} isn't in notices/LICENSES.txt: run \`npm run licenses\``);
});
