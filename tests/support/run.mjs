// What the checks of the real app stand on, on Windows (tests/windows) and on a Mac (tests/mac): the fake server and a
// line to it that can be cut, the built app with a profile of its own, and its pages over the debugging port. Those of
// the web version with a real server (tests/server/web.mjs) use its pages and its words too, and those on a TV (tests/tv) its
// server and its words.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
// The Android TV's checks (tests/tv) run on any computer.
const onTv = process.argv[1]?.startsWith(path.join(ROOT, 'tests', 'tv'));
/** Pictures of the screen and logs. */
export const OUT = path.join(ROOT, onTv ? 'check-tv' : ({ win32: 'check-windows', darwin: 'check-mac' }[process.platform] ?? 'check-server'));
/** The app's settings, sign-in and downloads for this run. */
export const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-check-'));
const SERVER_PORT = 8097;
const LINE_PORT = 8127;
export const DEBUG_PORT = 9224;
/** Where the app finds the server: through the line below. */
export const SERVER = `127.0.0.1:${LINE_PORT}`;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** What `f` gives once it gives something, or undefined after `ms`. Errors count as nothing yet. */
export async function until(f, ms = 10_000, every = 50) {
  for (const end = Date.now() + ms; ; ) {
    const v = await Promise.resolve().then(f).catch(() => undefined);
    if (v) return v;
    if (Date.now() > end) return undefined;
    await sleep(every);
  }
}

// ---------------------------------------------------------------- what a check says

const lines = [];
let failed = 0;
export function say(text) {
  lines.push(text);
  console.log(text);
}
export function ok(what, value, more) {
  if (!value) failed++;
  say(`${value ? 'ok  ' : 'FAIL'} ${what}${more === undefined || more === '' ? '' : `  · ${typeof more === 'string' ? more : JSON.stringify(more)}`}`);
  return value;
}
/** Empties the folder for pictures and logs. */
export function begin() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
}
/** The last line, all of them in a file, and the end of the run. */
export function finish() {
  say(`\n${failed ? `${failed} failed` : 'All fine'}`);
  fs.writeFileSync(path.join(OUT, 'report.txt'), lines.join('\n'));
  process.exit(failed ? 1 : 0);
}

export const running = [];
const logTo = (name) => fs.openSync(path.join(OUT, name), 'a');
export async function stopAll() {
  for (const p of running) p.kill();
}
// Nothing stays behind when the check itself is stopped.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGALRM']) process.on(signal, () => stopAll().then(() => process.exit(1)));

// ---------------------------------------------------------------- the fake server, and the line to it

export async function startServer() {
  const log = logTo('server.log');
  running.push(spawn(process.execPath, ['scripts/mock-jellyfin.mjs'], { cwd: ROOT, env: { ...process.env, MOCK_PORT: String(SERVER_PORT), MOCK_REAL_SIZES: '1' }, stdio: ['ignore', log, log] }));
  // The first time it makes its sample video.
  if (!(await until(async () => (await fetch(`http://127.0.0.1:${SERVER_PORT}/System/Info/Public`)).ok, 300_000, 500))) throw new Error('The fake server didn’t start.');
}
/** The fake server's switches (scripts/mock-jellyfin.mjs), such as `junk=m-4`. None: as it was. */
export const mock = (query = '') => fetch(`http://127.0.0.1:${SERVER_PORT}/mock${query && `?${query}`}`);
/** What the apps told the server that matches, oldest first. */
export const told = (what) => fs.readFileSync(path.join(ROOT, '.mock-media', 'requests.log'), 'utf8').split('\n').filter((l) => what.test(l));

/** How fast videos come over a slow line: three times what the sample needs. */
const SLOW_BYTES = 45 * 1024;
const pairs = new Set();
let lineIs = 'on';
/**
 * The connection to the server. 'cut' closes it and refuses new ones; 'stall' keeps it open with
 * nothing coming; 'on' is as usual, 'slow' too but for videos, which come at SLOW_BYTES. With
 * `renew` only new connections get through, as after the network has changed.
 */
export function line(is, { renew = false } = {}) {
  lineIs = is;
  for (const p of [...pairs]) {
    if (is === 'cut') p.end();
    else if (is === 'stall') p.b.pause();
    else if (renew) p.dead = true;
    else if (!p.dead) p.b.resume();
  }
}
const quiet = (p) => p.dead || lineIs === 'stall';
export const startLine = () =>
  new Promise((ready) => {
    net
      .createServer((a) => {
        if (lineIs === 'cut') return a.destroy();
        const b = net.connect(SERVER_PORT, '127.0.0.1');
        const p = { a, b, end: () => (a.destroy(), b.destroy(), pairs.delete(p)) };
        pairs.add(p);
        for (const s of [a, b]) s.on('error', p.end).on('close', p.end);
        a.on('data', (d) => {
          if (d.includes('/stream?static=true')) p.video = true;
          b.write(d);
        });
        b.on('data', (d) => {
          const go = () => !quiet(p) && b.resume();
          const room = a.write(d);
          if (room && !(p.video && lineIs === 'slow')) return;
          b.pause();
          if (room) setTimeout(go, (d.length / SLOW_BYTES) * 1000);
          else a.once('drain', go);
        });
        if (quiet(p)) b.pause();
      })
      .listen(LINE_PORT, '127.0.0.1', ready);
  });

// ---------------------------------------------------------------- the app

let app;
/** Starts the app: the built one in this folder, or a packaged one (`exe`). Without a `profile` it uses its usual one. */
export async function startApp({ exe, profile = PROFILE, args = [] } = {}) {
  const log = logTo('app.log');
  const env = { ...process.env, ...(profile && { MARQUEE_USER_DATA: profile }), MARQUEE_MPV_LOG: path.join(OUT, 'mpv.log') };
  app = spawn(exe || require('electron'), [...(exe ? [] : ['.']), `--remote-debugging-port=${DEBUG_PORT}`, ...args], { cwd: ROOT, env, stdio: ['ignore', log, log] });
  app.on('exit', () => (app.gone = Date.now()));
  running.push(app);
  return page((url) => !url.includes('#overlay'), 30_000);
}
/** What the app has said so far: its log. */
export const appSaid = () => fs.readFileSync(path.join(OUT, 'app.log'), 'utf8');
/** When the app ended, or undefined while it runs. */
export const appGone = () => app?.gone;
export const appPid = () => app.pid;

/** What went wrong in the app's pages. */
export const errors = [];
/** One of the app's pages, or of a browser that's `at` another address, over the debugging port. */
export async function page(match, ms = 15_000, at = 'marquee-app:') {
  const found = await until(async () => (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json()).find((t) => t.type === 'page' && t.url.startsWith(at) && match(t.url)), ms);
  if (!found) throw new Error('That page isn’t there.');
  const ws = new WebSocket(found.webSocketDebuggerUrl);
  await new Promise((yes, no) => (ws.addEventListener('open', yes), ws.addEventListener('error', no)));
  let id = 0;
  const waiting = new Map();
  const heard = new Map();
  const p = { open: true, on: (method, f) => heard.set(method, f) };
  ws.addEventListener('close', () => {
    p.open = false;
    for (const w of waiting.values()) w({ error: { message: 'The page has closed.' } });
  });
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) (waiting.get(m.id)?.(m), waiting.delete(m.id));
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else heard.get(m.method)?.(m.params);
  });
  p.send = (method, params = {}) =>
    new Promise((yes, no) => {
      if (!p.open) return no(new Error('The page has closed.'));
      waiting.set(++id, (m) => (m.error ? no(new Error(m.error.message)) : yes(m.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
  p.eval = async (expression) => {
    const r = await p.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  p.until = (expression, ms, every) => until(() => p.eval(expression), ms, every);
  /** Lets go of the page. The browser doesn't mind one that hangs for as long as someone looks into it. */
  p.close = () => ws.close();
  p.type = (text) => p.send('Input.insertText', { text });
  /** Clicks something through the page; the mouse itself goes through the system (app.mjs). */
  p.click = async (selector) => {
    if (!(await p.eval(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e?.scrollIntoView({ block: 'nearest' }); e?.click(); return !!e; })()`))) throw new Error(`There’s no ${selector}.`);
  };
  await p.send('Runtime.enable');
  return p;
}
