// Bundles the Electron main + preload scripts (TypeScript) into dist-electron/, with all they use but koffi, which is
// native: what's in package.json's `dependencies` is packed into the app as it is.
import { build } from 'esbuild';

export async function buildElectron({ dev = false } = {}) {
  await build({
    entryPoints: { main: 'electron/main.ts', preload: 'electron/preload.ts' },
    outdir: 'dist-electron',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron', 'koffi'],
    sourcemap: dev ? 'inline' : false,
    minify: !dev,
    logLevel: 'info',
  });
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('build-electron.mjs')) {
  await buildElectron();
}
