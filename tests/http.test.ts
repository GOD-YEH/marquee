import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answers, fetchJson, httpMessage, isUnreachable, onServer, readableError } from '../electron/http';
import { doubt, onReach, reached } from '../src/reach';
import { json, serve } from './support/server';

test('errors are plain sentences', () => {
  assert.deepEqual([401, 403, 404, 400, 503].map(httpMessage), [
    'You were signed out by the server.',
    'The server doesn’t allow your account to do that.',
    'The server couldn’t find that. It may have been removed.',
    'The server turned that down (error 400).',
    'The server ran into a problem (error 503).',
  ]);
  const timeout = readableError(new DOMException('x', 'TimeoutError'));
  assert.equal(timeout.message, 'The server took too long to answer.');
  assert.ok(isUnreachable(timeout));
  const abort = new DOMException('x', 'AbortError');
  assert.equal(readableError(abort), abort as unknown, 'given up on purpose');
  assert.equal(readableError(new TypeError('Failed to fetch')).message, 'Couldn’t reach the server.');
});

test('reads what the server says', async (t) => {
  const s = await serve(t, (_, res) => json(res, { a: 1 }));
  assert.deepEqual(await fetchJson(s.url, {}), { a: 1 });
  s.answer = (_, res) => res.writeHead(204).end();
  assert.equal(await fetchJson(s.url, {}), null);
  s.answer = (_, res) => res.end('<html>');
  await assert.rejects(fetchJson(s.url, {}), { message: 'The server’s reply couldn’t be read.' });
  s.answer = (_, res) => json(res, {}, 404);
  await assert.rejects(fetchJson(s.url, {}), { status: 404 });
  s.answer = (_, res) => res.destroy();
  await assert.rejects(fetchJson(s.url, {}), { unreachable: true });
  s.answer = () => {};
  await assert.rejects(fetchJson(s.url, { signal: AbortSignal.timeout(30) }), { message: 'The server took too long to answer.' });
});

test('an address is on the server, or it isn’t', () => {
  for (const url of ['http://nas:8096/Videos/1/stream', 'HTTP://NAS:8096/', 'http://nas:8096']) assert.equal(onServer(url, 'http://nas:8096'), true, url);
  for (const url of ['http://nas/Videos/1', 'https://nas:8096/Videos/1', 'http://nas:8096.example.com/', 'http://other:8096/', 'C:\\Films\\a.mkv', '/films/a.mkv', '']) assert.equal(onServer(url, 'http://nas:8096'), false, url);
  assert.equal(onServer('https://home.example.com/jellyfin/Videos/1', 'https://home.example.com/jellyfin/'), true);
  assert.equal(onServer('https://home.example.com/jellyfin2/Videos/1', 'https://home.example.com/jellyfin'), false, 'beside it');
  assert.equal(onServer('https://home.example.com:443/jellyfin', 'https://home.example.com/jellyfin'), true);
});

test('any answer means the server is there', async (t) => {
  const s = await serve(t, (_, res) => json(res, {}, 503));
  assert.equal(await answers(s.url), true);
  s.close();
  assert.equal(await answers(s.url), false);
});

test('away and back are told once each', () => {
  const news: string[] = [];
  const stop = onReach((n) => news.push(n));
  reached(true);
  doubt();
  reached(false);
  reached(false);
  doubt(); // nothing new: it's known to be away
  reached(true);
  reached(true);
  assert.deepEqual(news, ['doubt', 'away', 'back']);
  stop();
  reached(false);
  reached(true);
  assert.equal(news.length, 3);
});
