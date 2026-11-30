// Downloads the latest mpv Windows x64 build (shinchiro/mpv-winbuild-cmake on GitHub)
// and extracts mpv.exe into resources/mpv/. Your mpv.conf / input.conf there are kept.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { path7za } = require('7zip-bin');

const dest = path.resolve('resources', 'mpv');
const api = 'https://api.github.com/repos/shinchiro/mpv-winbuild-cmake/releases/latest';

const rel = await (await fetch(api, { headers: { 'User-Agent': 'marquee-build-script' } })).json();
// Prefer the plain x86_64 build (works on every 64-bit CPU); skip -v3, -dev and ffmpeg assets.
const asset = (rel.assets || []).find((a) => /^mpv-x86_64-\d{8}-git-[0-9a-f]+\.7z$/.test(a.name));
if (!asset) {
  console.error('Could not find an mpv x86_64 asset in the latest release:', rel.html_url);
  process.exit(1);
}
console.log(`Downloading ${asset.name} (${(asset.size / 1048576).toFixed(1)} MB) from ${rel.html_url}`);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-mpv-'));
const archive = path.join(tmp, asset.name);
const res = await fetch(asset.browser_download_url);
if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
fs.writeFileSync(archive, Buffer.from(await res.arrayBuffer()));

const out = path.join(tmp, 'x');
execFileSync(path7za, ['x', archive, `-o${out}`, '-y'], { stdio: 'ignore' });

fs.mkdirSync(dest, { recursive: true });
for (const name of fs.readdirSync(out)) {
  if (/^mpv\.(exe|com)$|\.dll$/i.test(name)) fs.copyFileSync(path.join(out, name), path.join(dest, name));
}
fs.rmSync(tmp, { recursive: true, force: true });

// The bundled build is GPL-3.0 (see THIRD_PARTY_NOTICES.md); ship the license text with it.
const gpl = await fetch('https://www.gnu.org/licenses/gpl-3.0.txt', { headers: { 'User-Agent': 'marquee-build-script' } });
if (!gpl.ok) throw new Error(`GPL text download failed: HTTP ${gpl.status}`);
fs.writeFileSync(path.join(dest, 'LICENSE-GPL-3.0.txt'), await gpl.text());
fs.writeFileSync(
  path.join(dest, 'SOURCE.txt'),
  `mpv Windows build: ${asset.name}\nRelease: ${rel.html_url}\nBuild scripts and sources: https://github.com/shinchiro/mpv-winbuild-cmake\nmpv source: https://github.com/mpv-player/mpv\n`,
);
console.log(`mpv installed to ${dest}`);
