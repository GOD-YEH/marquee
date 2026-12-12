import fs from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// The app version shown in Settings and sent to the Jellyfin server.
const { version } = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Content-Security-Policy for the packaged app. Scripts only from the app itself;
// images, video and API calls may go to any server, because the Jellyfin address
// is whatever the user signs in to, plus marquee-thumbs: for scrubbing thumbnails.
// (Build only: the dev server needs inline scripts.)
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  'img-src * data: blob: marquee-thumbs:',
  'media-src * blob:',
  'connect-src *',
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

export default defineConfig({
  plugins: [react(), csp()],
  define: { __APP_VERSION__: JSON.stringify(version), __WEB__: 'false' },
  base: './',
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5173, strictPort: true },
});
