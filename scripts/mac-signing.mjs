// One-time setup for `npm run mac`: makes a code-signing certificate that lives only in this Mac's
// login keychain, named "Marquee Local Signing". npm run mac signs every build with it.
//
// Why: a build signed ad hoc is a different program to macOS each time. Signed with the same certificate
// each time it's the same app, and keeps what it was allowed. The keychain is an exception: beside the
// certificate it keeps the fingerprint of every build it was opened to (the key's partition list), and only
// a certificate from Apple puts its owner there instead. So after each update it asks for your password once
// before Marquee can read your saved sign-in: choose Always Allow.
//
// The certificate isn't trusted by anything else and can't sign apps for other Macs. To remove it,
// delete "Marquee Local Signing" in Keychain Access.
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const IDENTITY = 'Marquee Local Signing';

/** The certificate's SHA-1 if it's in the keychain, else null. */
export function signingIdentity() {
  const r = spawnSync('security', ['find-identity', '-p', 'codesigning'], { encoding: 'utf8' });
  const line = (r.stdout || '').split('\n').find((l) => l.includes(`"${IDENTITY}"`));
  return line?.match(/\b([0-9A-F]{40})\b/)?.[1] ?? null;
}

function setup() {
  if (process.platform !== 'darwin') {
    console.error('This sets up signing for the Mac app, so it only runs on macOS.');
    process.exit(1);
  }
  const existing = signingIdentity();
  if (existing) {
    console.log(`"${IDENTITY}" is already in your keychain (${existing}). npm run mac uses it.`);
    return;
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-signing-'));
  const file = (name) => path.join(dir, name);
  // macOS's own openssl (LibreSSL) writes .p12 files the keychain can read.
  const openssl = (...args) => execFileSync('/usr/bin/openssl', args, { cwd: dir, stdio: 'pipe' });
  try {
    fs.writeFileSync(
      file('cert.cnf'),
      [
        '[req]',
        'distinguished_name = dn',
        'x509_extensions = ext',
        'prompt = no',
        '[dn]',
        `CN = ${IDENTITY}`,
        '[ext]',
        'basicConstraints = critical, CA:false',
        'keyUsage = critical, digitalSignature',
        'extendedKeyUsage = critical, codeSigning',
        '',
      ].join('\n'),
    );
    openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650', '-config', 'cert.cnf', '-keyout', 'key.pem', '-out', 'cert.pem');
    // The .p12 only carries the key into the keychain; its password is thrown away with it.
    const pass = crypto.randomBytes(18).toString('base64url');
    openssl('pkcs12', '-export', '-inkey', 'key.pem', '-in', 'cert.pem', '-name', IDENTITY, '-out', 'cert.p12', '-passout', `pass:${pass}`);
    const keychain = path.join(os.homedir(), 'Library', 'Keychains', 'login.keychain-db');
    // -T lets codesign use the key; macOS may still ask once to allow it (choose Always Allow).
    execFileSync('security', ['import', file('cert.p12'), '-k', keychain, '-P', pass, '-T', '/usr/bin/codesign'], { stdio: 'pipe' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const added = signingIdentity();
  if (!added) {
    console.error(`The certificate was imported, but codesign can't see "${IDENTITY}". Check Keychain Access.`);
    process.exit(1);
  }
  console.log(`Added "${IDENTITY}" (${added}) to your login keychain. npm run mac signs with it from now on.`);
}

// Run directly (npm run mac:signing), not when install-mac.mjs imports it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) setup();
