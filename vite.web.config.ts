// Builds the web (browser) version of Marquee into dist-web/: the same screens
// as the desktop app, with src/web standing in for Electron. Serve dist-web/
// from any static host; see README "Web version".
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const { version } = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// The Jellyfin server is whatever address the user signs in to, so API calls,
// images and video may go anywhere. Scripts only come from this site; hls.js
// runs its worker from a blob. (Build only: the dev server needs inline scripts.)
const CSP = [
  "default-src 'self'",
  // 'wasm-unsafe-eval' lets the subtitle renderer (libass, WebAssembly) compile; it allows no JavaScript eval.
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  'img-src * data: blob:',
  'media-src * blob:',
  'connect-src *',
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

const csp = (): Plugin => ({
  name: 'marquee-web-csp',
  apply: 'build',
  transformIndexHtml: (html) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
});

/** What's inside and under which licenses goes along with every copy (dist-web/notices/). */
const notices = (): Plugin => ({
  name: 'marquee-web-notices',
  apply: 'build',
  generateBundle() {
    for (const file of ['THIRD_PARTY_NOTICES.md', 'LICENSES.txt'])
      this.emitFile({ type: 'asset', fileName: `notices/${file}`, source: fs.readFileSync(new URL(`./notices/${file}`, import.meta.url)) });
  },
});

export default defineConfig({
  root: fileURLToPath(new URL('./web', import.meta.url)),
  // The entry and the shared screens live in src/, beside web/ rather than inside it.
  resolve: { alias: [{ find: /^\/src\//, replacement: fileURLToPath(new URL('./src/', import.meta.url)) }] },
  plugins: [react(), csp(), notices()],
  define: { __APP_VERSION__: JSON.stringify(version), __WEB__: 'true', __BUILD_COMMIT__: '""' },
  // The subtitle renderer's worker is an ES module (it imports its WebAssembly glue).
  worker: { format: 'es' },
  // Pages live at real paths (/item/…), so assets load from the site root.
  base: '/',
  // hls.js (about 600 kB) loads only when a video needs the server's stream.
  build: { outDir: fileURLToPath(new URL('./dist-web', import.meta.url)), emptyOutDir: true, chunkSizeWarningLimit: 700 },
  server: { port: 5174, strictPort: true, fs: { allow: ['..'] } },
  preview: { port: 4174, strictPort: true },
});
