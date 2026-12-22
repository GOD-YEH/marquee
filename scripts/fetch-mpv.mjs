// Downloads the pinned mpv Windows x64 build (shinchiro/mpv-winbuild-cmake on GitHub), checks it
// against its SHA-256 and extracts mpv.exe into resources/mpv/. Your mpv.conf / input.conf there are kept.
//
// Every release ships the same mpv, and a changed or swapped file is refused. To move to a newer
// build: `node scripts/fetch-mpv.mjs --latest` prints the newest release's tag, file and checksum
// (GitHub's own digest) to put below; then test playback on Windows before releasing.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { path7za } = require('7zip-bin');

const PINNED = {
  tag: '20261210',
  name: 'mpv-x86_64-20261210-git-afd386480c.7z',
  sha256: 'f91b579ecbbf620c7dcd4de100e5a79589fb5ea224e9d2e95c78c792d5eea63a',
};

const dest = path.resolve('resources', 'mpv');
const repo = 'https://api.github.com/repos/shinchiro/mpv-winbuild-cmake/releases';
const headers = { 'User-Agent': 'marquee-build-script' };
// The plain x86_64 build (works on every 64-bit CPU); not the -v3, -dev or ffmpeg assets.
const isPlainBuild = (name) => /^mpv-x86_64-\d{8}-git-[0-9a-f]+\.7z$/.test(name);

if (process.argv.includes('--latest')) {
  const rel = await (await fetch(`${repo}/latest`, { headers })).json();
  const a = (rel.assets || []).find((x) => isPlainBuild(x.name));
  console.log(a ? `tag: '${rel.tag_name}',\nname: '${a.name}',\nsha256: '${String(a.digest).replace(/^sha256:/, '')}',` : `No x86_64 build in ${rel.html_url}`);
  process.exit(a ? 0 : 1);
}

const rel = await (await fetch(`${repo}/tags/${PINNED.tag}`, { headers })).json();
const asset = (rel.assets || []).find((a) => a.name === PINNED.name);
if (!asset) {
  console.error(`The pinned mpv build ${PINNED.name} is no longer in release ${PINNED.tag}. Pick a newer one with --latest.`);
  process.exit(1);
}
console.log(`Downloading ${asset.name} (${(asset.size / 1048576).toFixed(1)} MB) from ${rel.html_url}`);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-mpv-'));
const archive = path.join(tmp, asset.name);
const res = await fetch(asset.browser_download_url);
if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
const bytes = Buffer.from(await res.arrayBuffer());
const sum = crypto.createHash('sha256').update(bytes).digest('hex');
if (sum !== PINNED.sha256) {
  console.error(`mpv download doesn't match its pinned checksum (got ${sum}, expected ${PINNED.sha256}). Not using it.`);
  process.exit(1);
}
fs.writeFileSync(archive, bytes);

const out = path.join(tmp, 'x');
execFileSync(path7za, ['x', archive, `-o${out}`, '-y'], { stdio: 'ignore' });

fs.mkdirSync(dest, { recursive: true });
for (const name of fs.readdirSync(out)) {
  if (/^mpv\.(exe|com)$|\.dll$/i.test(name)) fs.copyFileSync(path.join(out, name), path.join(dest, name));
}
fs.rmSync(tmp, { recursive: true, force: true });

// The bundled build is GPL-3.0 (see notices/THIRD_PARTY_NOTICES.md); ship the license text with it.
const gpl = await fetch('https://www.gnu.org/licenses/gpl-3.0.txt', { headers: { 'User-Agent': 'marquee-build-script' } });
if (!gpl.ok) throw new Error(`GPL text download failed: HTTP ${gpl.status}`);
fs.writeFileSync(path.join(dest, 'LICENSE-GPL-3.0.txt'), await gpl.text());
fs.writeFileSync(
  path.join(dest, 'SOURCE.txt'),
  `mpv Windows build: ${asset.name}\nRelease: ${rel.html_url}\nBuild scripts and sources: https://github.com/shinchiro/mpv-winbuild-cmake\nmpv source: https://github.com/mpv-player/mpv\n`,
);
console.log(`mpv installed to ${dest}`);
