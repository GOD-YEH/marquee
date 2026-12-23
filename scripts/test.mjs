// Runs the unit tests in tests/. esbuild bundles each one with the app's own TypeScript, and Node's
// test runner runs them. `npm test` for all of them, `npm test -- names fetch` for some.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../tests/', import.meta.url));
const only = process.argv.slice(2);
const names = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.test.ts'))
  .map((f) => f.slice(0, -'.ts'.length))
  .filter((n) => !only.length || only.some((o) => n.toLowerCase().includes(o.toLowerCase())));
if (!names.length) {
  console.error(`No tests called ${only.join(', ')} in tests/.`);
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
    alias: { electron: path.join(dir, 'support/electron.ts') },
    define: { __APP_VERSION__: '"0.0.0"', __WEB__: 'false', __BUILD_COMMIT__: '""' },
  });
  const run = spawnSync(process.execPath, ['--enable-source-maps', '--test', ...names.map((n) => path.join(out, `${n}.js`))], { stdio: 'inherit' });
  process.exitCode = run.status ?? 1;
} finally {
  fs.rmSync(out, { recursive: true, force: true });
}
