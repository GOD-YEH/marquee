// Runs the unit tests in tests/. esbuild bundles each one with the app's own TypeScript, and Node's
// test runner runs them. `npm test` for all of them, `npm test -- names fetch` for some. With --server it's those in
// tests/server, which need a real Jellyfin server (tests/server/start.mjs), one after the other.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const real = process.argv.includes('--server');
const tests = fileURLToPath(new URL('../tests/', import.meta.url));
const dir = real ? path.join(tests, 'server') : tests;
const only = process.argv.slice(2).filter((x) => x !== '--server');
const names = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.test.ts'))
  .map((f) => f.slice(0, -'.ts'.length))
  .filter((n) => !only.length || only.some((o) => n.toLowerCase().includes(o.toLowerCase())));
if (!names.length) {
  console.error(`No tests called ${only.join(', ')} in ${path.relative('.', dir)}.`);
  process.exit(1);
}

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-tests-'));
try {
  await build({
    entryPoints: names.map((n) => path.join(dir, `${n}.ts`)),
    outdir: out,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    sourcemap: 'inline',
    logLevel: 'warning',
    // Electron itself isn't there: a stand-in with the few things the tested files use.
    alias: { electron: path.join(tests, 'support/electron.ts') },
    // A text file as Vite gives it.
    plugins: [{ name: 'raw', setup: (b) => void b.onLoad({ filter: /\.txt$/ }, (a) => ({ contents: fs.readFileSync(a.path, 'utf8'), loader: 'text' })) }],
    define: { __APP_VERSION__: '"0.0.0"', __WEB__: 'false', __BUILD_COMMIT__: '""' },
  });
  const run = spawnSync(process.execPath, ['--enable-source-maps', '--test', ...(real ? ['--test-concurrency=1'] : []), ...names.map((n) => path.join(out, `${n}.js`))], { stdio: 'inherit' });
  process.exitCode = run.status ?? 1;
} finally {
  fs.rmSync(out, { recursive: true, force: true });
}
