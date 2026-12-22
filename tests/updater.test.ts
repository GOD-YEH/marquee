import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isNewer, reason } from '../electron/updater';

test('compares versions by number', () => {
  assert.equal(isNewer('0.3.1', '0.3.0'), true);
  assert.equal(isNewer('0.3.10', '0.3.9'), true);
  assert.equal(isNewer('1.0.0', '0.9.9'), true);
  assert.equal(isNewer('0.3.0', '0.3.0'), false);
  assert.equal(isNewer('0.2.9', '0.3.0'), false);
  assert.equal(isNewer('', '0.3.0'), false);
  assert.equal(isNewer('nightly', '0.3.0'), false);
});

test('says why in words', () => {
  const said = {
    'net::ERR_INTERNET_DISCONNECTED': 'Couldn’t reach GitHub. Check your connection.',
    'fetch failed': 'Couldn’t reach GitHub. Check your connection.',
    'The operation was aborted due to timeout': 'Couldn’t reach GitHub. Check your connection.',
    'getaddrinfo ENOTFOUND github.com': 'Couldn’t reach GitHub. Check your connection.',
    'HttpError: 503 "method: GET url: https://…"': 'GitHub answered with an error (503).',
    'sha512 checksum mismatch, expected a, got b': 'The file arrived damaged.',
    'ENOSPC: no space left on device, write': 'There isn’t enough space.',
    'Cannot read properties of undefined': 'Something went wrong. Try again later.',
  };
  for (const [text, words] of Object.entries(said)) assert.equal(reason(new Error(text)), words, text);
  assert.equal(reason(undefined), 'Something went wrong. Try again later.');
});
