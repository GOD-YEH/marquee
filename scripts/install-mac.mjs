// Builds the Mac app from this checkout and installs it as /Applications/Marquee.app, replacing
// the one there. Run it again whenever the code changes:  npm run mac  (or  npm run mac -- --no-open)
//
// The Mac app plays video with the web version's player (src/macPlayer.ts). It's not signed with a
// developer ID: it's for this Mac only. It's signed with this Mac's own "Marquee Local Signing"
// certificate if  npm run mac:signing  has made one, and ad hoc otherwise.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IDENTITY, signingIdentity } from './mac-signing.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dest = '/Applications/Marquee.app';
const bundleId = 'app.marquee.player';
const open = !process.argv.includes('--no-open');

if (process.platform !== 'darwin') {
  console.error('npm run mac builds the Mac app, so it only runs on macOS.');
  process.exit(1);
}

function run(cmd, args) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`\n${cmd} ${args[0]} failed, so the installed app was left as it was.`);
    process.exit(r.status || 1);
  }
}

const isRunning = () => spawnSync('pgrep', ['-f', `${dest}/Contents/MacOS/`], { stdio: 'ignore' }).status === 0;

// 1. Build the app (type-check, renderer, main process), then package it for this Mac's chip.
run('npm', ['run', 'build']);
run('npx', ['electron-builder', '--mac', '--dir', '--config', 'electron-builder.yml', '--publish', 'never']);
const built = ['mac-arm64', 'mac', 'mac-universal'].map((d) => path.join(root, 'release', d, 'Marquee.app')).find((p) => fs.existsSync(p));
if (!built) {
  console.error('\nThe build finished but release/mac*/Marquee.app is missing.');
  process.exit(1);
}

// 2. Quit the installed copy if it's open, and wait for it to close.
if (isRunning()) {
  console.log('\nQuitting the open Marquee…');
  spawnSync('osascript', ['-e', `tell application id "${bundleId}" to quit`], { stdio: 'ignore' });
  const wait = () => {
    for (let i = 0; i < 50 && isRunning(); i++) execFileSync('sleep', ['0.2']);
  };
  wait();
  // Up to 0.7.2 it could hang there, while macOS waited for the answer to its question about the keychain.
  if (isRunning()) {
    spawnSync('pkill', ['-KILL', '-f', `${dest}/Contents/MacOS/`]);
    wait();
  }
  if (isRunning()) {
    console.error('Marquee is still open. Quit it, then run npm run mac again.');
    process.exit(1);
  }
}

// 3. Replace the installed app, and sign the copy so macOS will run it.
fs.rmSync(dest, { recursive: true, force: true });
execFileSync('ditto', [built, dest]);
const identity = signingIdentity();
if (identity) console.log(`\nSigning with "${IDENTITY}"…`);
else console.log('\nSigning ad hoc. Run  npm run mac:signing  once to have a certificate for it.');
execFileSync('codesign', ['--force', '--deep', '--sign', identity || '-', dest], { stdio: identity ? 'inherit' : 'ignore' });

const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
let commit = '';
try {
  commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
} catch {
  /* not a git checkout */
}
console.log(`\nInstalled Marquee ${version}${commit ? ` (${commit})` : ''} in ${dest}.`);
console.log('macOS asks for your password once, before it may read its saved sign-in: choose Always Allow.');
if (open) execFileSync('open', [dest]);
