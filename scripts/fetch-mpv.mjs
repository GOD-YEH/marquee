// Downloads the pinned mpv Windows x64 build (shinchiro/mpv-winbuild-cmake on GitHub), checks it
// against its SHA-256 and extracts mpv.exe into resources/mpv/, next to its settings and licence.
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
const repo = 'https://github.com/shinchiro/mpv-winbuild-cmake/releases';
const headers = { 'User-Agent': 'marquee-build-script' };
/** The network can fail for a moment, which shouldn't fail a release. */
const TRIES = 4;
// The plain x86_64 build (works on every 64-bit CPU); not the -v3, -dev or ffmpeg assets.
const isPlainBuild = (name) => /^mpv-x86_64-\d{8}-git-[0-9a-f]+\.7z$/.test(name);

if (process.argv.includes('--latest')) {
  const rel = await (await fetch('https://api.github.com/repos/shinchiro/mpv-winbuild-cmake/releases/latest', { headers })).json();
  const a = (rel.assets || []).find((x) => isPlainBuild(x.name));
  console.log(a ? `tag: '${rel.tag_name}',\nname: '${a.name}',\nsha256: '${String(a.digest).replace(/^sha256:/, '')}',` : `No x86_64 build in ${rel.html_url}`);
  process.exit(a ? 0 : 1);
}

async function download(url) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { headers });
      if (res.status === 404) {
        console.error(`The pinned mpv build ${PINNED.name} is no longer in release ${PINNED.tag}. Pick a newer one with --latest.`);
        process.exit(1);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (i === TRIES) throw e;
      console.log(`That didn’t work (${e.cause?.message ?? e.message}). Trying again…`);
      await new Promise((r) => setTimeout(r, i * 3000));
    }
  }
}
console.log(`Downloading ${PINNED.name}…`);
const bytes = await download(`${repo}/download/${PINNED.tag}/${PINNED.name}`);
const sum = crypto.createHash('sha256').update(bytes).digest('hex');
if (sum !== PINNED.sha256) {
  console.error(`mpv download doesn't match its pinned checksum (got ${sum}, expected ${PINNED.sha256}). Not using it.`);
  process.exit(1);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-mpv-'));
const archive = path.join(tmp, PINNED.name);
fs.writeFileSync(archive, bytes);

const out = path.join(tmp, 'x');
execFileSync(path7za, ['x', archive, `-o${out}`, '-y'], { stdio: 'ignore' });

fs.mkdirSync(dest, { recursive: true });
for (const name of fs.readdirSync(out)) {
  if (/^mpv\.(exe|com)$|\.dll$/i.test(name)) fs.copyFileSync(path.join(out, name), path.join(dest, name));
}
fs.rmSync(tmp, { recursive: true, force: true });

// mpv doesn't start without Vulkan's loader, whatever it draws with. That comes with the driver of a graphics card,
// so some PCs have none, and some one that's too old for this mpv. The one in Electron is always right for it.
if (process.platform === 'win32') {
  const electron = path.resolve('node_modules', 'electron');
  const loader = path.join(electron, 'dist', 'vulkan-1.dll');
  // Electron's own program comes with its first start, not with npm install.
  if (!fs.existsSync(loader)) execFileSync(process.execPath, [path.join(electron, 'install.js')], { stdio: 'inherit' });
  fs.copyFileSync(loader, path.join(dest, 'vulkan-1.dll'));
}

// The bundled build is GPL-3.0 (see notices/THIRD_PARTY_NOTICES.md): its text and this ship with it.
fs.writeFileSync(
  path.join(dest, 'SOURCE.txt'),
  `mpv Windows build: ${PINNED.name}\nRelease: ${repo}/tag/${PINNED.tag}\nBuild scripts and sources: https://github.com/shinchiro/mpv-winbuild-cmake\nmpv source: https://github.com/mpv-player/mpv\n`,
);
console.log(`mpv installed to ${dest}`);
