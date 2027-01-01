import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// The app version shown in Settings and sent to the Jellyfin server.
const { version } = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// The commit being built, for the Mac app's Settings ("which build do I have?"). Blank outside git.
function buildCommit() {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
}

// Content-Security-Policy for the packaged app. Scripts only from the app itself;
// images, video and API calls may go to any server, because the Jellyfin address
// is whatever the user signs in to, plus marquee-thumbs: for scrubbing thumbnails and
// marquee-media: for downloaded videos, subtitles and artwork (electron/downloads.ts). A * doesn't
// cover the app's own schemes, so they're named.
// (Build only: the dev server needs inline scripts.)
const CSP = [
  "default-src 'self'",
  // 'wasm-unsafe-eval' lets the subtitle renderer (libass, WebAssembly) compile; it allows no JavaScript eval.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  'img-src * data: blob: marquee-thumbs: marquee-media:',
  'media-src * blob: marquee-media:',
  // hls.js runs its stream parser in a worker made from a blob; the subtitle renderer's worker is a file.
  "worker-src 'self' blob:",
  'connect-src * marquee-media:',
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const csp = (): Plugin => ({
  name: 'marquee-csp',
  apply: 'build',
  transformIndexHtml: (html) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
});

/** The subtitle renderer's build for older browsers stays out (2 MB): the app's own Chromium takes the modern one. */
const modernSubtitles = (): Plugin => ({
  name: 'marquee-modern-subtitles',
  apply: 'build',
  enforce: 'pre',
  transform: (code, id) => (/jassub(Urls)?\.[jt]s$/.test(id) ? code.replace(/jassub-worker\.(js|wasm)/g, 'jassub-worker-modern.$1') : undefined),
});

export default defineConfig({
  plugins: [react(), csp(), modernSubtitles()],
  define: { __APP_VERSION__: JSON.stringify(version), __WEB__: 'false', __BUILD_COMMIT__: JSON.stringify(buildCommit()) },
  base: './',
  // The subtitle renderer's worker is an ES module (it imports its WebAssembly glue).
  worker: { format: 'es' },
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5173, strictPort: true },
});
