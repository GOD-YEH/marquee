// What the Windows checks (check.mjs) stand on: the fake server and a line to it that can be cut,
// the built app with a profile of its own, its pages over the debugging port, mpv over its pipe, and
// the screen, keys and mouse through Windows itself, so what's tested is what a person would get.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import koffi from 'koffi';

const require = createRequire(import.meta.url);
export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
/** Pictures of the screen and logs. */
export const OUT = path.join(ROOT, 'check-windows');
/** The app's settings, sign-in and downloads for this run. */
export const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'marquee-check-'));
const SERVER_PORT = 8097;
const LINE_PORT = 8127;
const DEBUG_PORT = 9224;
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

const running = [];
const logTo = (name) => fs.openSync(path.join(OUT, name), 'a');
export async function stopAll() {
  for (const p of running) p.kill();
}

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
export async function startApp({ exe, profile = PROFILE } = {}) {
  const log = logTo('app.log');
  const env = { ...process.env, ...(profile && { MARQUEE_USER_DATA: profile }), MARQUEE_MPV_LOG: path.join(OUT, 'mpv.log') };
  app = spawn(exe || require('electron'), [...(exe ? [] : ['.']), `--remote-debugging-port=${DEBUG_PORT}`], { cwd: ROOT, env, stdio: ['ignore', log, log] });
  app.on('exit', () => (app.gone = Date.now()));
  running.push(app);
  return page((url) => !url.includes('#overlay'), 30_000);
}
/** When the app ended, or undefined while it runs. */
export const appGone = () => app?.gone;
export const appPid = () => app.pid;

/** What went wrong in the app's pages. */
export const errors = [];
/** One of the app's pages, over the debugging port. */
export async function page(match, ms = 15_000) {
  const found = await until(async () => (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json()).find((t) => t.type === 'page' && t.url.startsWith('marquee-app:') && match(t.url)), ms);
  if (!found) throw new Error('That page isn’t there.');
  const ws = new WebSocket(found.webSocketDebuggerUrl);
  await new Promise((yes, no) => (ws.addEventListener('open', yes), ws.addEventListener('error', no)));
  let id = 0;
  const waiting = new Map();
  const p = { open: true };
  ws.addEventListener('close', () => {
    p.open = false;
    for (const w of waiting.values()) w({ error: { message: 'The page has closed.' } });
  });
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) (waiting.get(m.id)?.(m), waiting.delete(m.id));
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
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
  p.type = (text) => p.send('Input.insertText', { text });
  /** Clicks something through the page (`click` in the mouse part below goes through Windows). */
  p.click = async (selector) => {
    if (!(await p.eval(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e?.scrollIntoView({ block: 'nearest' }); e?.click(); return !!e; })()`))) throw new Error(`There’s no ${selector}.`);
  };
  await p.send('Runtime.enable');
  return p;
}

// ---------------------------------------------------------------- mpv, over the pipe the app uses too

/** The pipes of the mpvs there are, the newest last (its name ends with how many there have been). */
export const pipes = () => {
  const nth = (n) => Number(n.split('-').pop());
  return fs.readdirSync('\\\\.\\pipe\\').filter((n) => n.startsWith('marquee-mpv-')).sort((a, b) => nth(a) - nth(b));
};
export async function mpv(ms = 15_000) {
  const pipe = await until(() => pipes().at(-1), ms);
  if (!pipe) throw new Error('mpv isn’t running.');
  const sock = net.connect(`\\\\.\\pipe\\${pipe}`);
  await new Promise((yes, no) => sock.once('connect', yes).once('error', no));
  let id = 0;
  let text = '';
  const waiting = new Map();
  const watched = new Map();
  sock.setEncoding('utf8').on('error', () => undefined);
  sock.on('close', () => waiting.forEach((w) => w({ error: 'mpv has gone' })));
  sock.on('data', (d) => {
    const lines = (text += d).split('\n');
    text = lines.pop();
    for (const l of lines.filter(Boolean)) {
      const m = JSON.parse(l);
      if (m.request_id) (waiting.get(m.request_id)?.(m), waiting.delete(m.request_id));
      else if (m.event === 'property-change') watched.get(m.name)?.(m.data);
    }
  });
  const command = (...args) =>
    new Promise((yes, no) => {
      waiting.set(++id, (m) => (m.error === 'success' ? yes(m.data) : no(new Error(`${args.join(' ')}: ${m.error}`))));
      sock.write(`${JSON.stringify({ command: args, request_id: id })}\n`);
    });
  /** Calls `then` with a property's value, now and whenever it changes. */
  const watch = (name, then) => (watched.set(name, then), command('observe_property', watched.size, name));
  return { command, get: (name) => command('get_property', name), watch, close: () => sock.destroy() };
}

// ---------------------------------------------------------------- Windows: its windows, keys, mouse and screen

const user32 = koffi.load('user32.dll');
koffi.struct('RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
koffi.struct('POINT', { x: 'int32', y: 'int32' });
const win = {
  next: user32.func('intptr __stdcall FindWindowExW(intptr parent, intptr after, str16 cls, str16 title)'),
  pid: user32.func('uint32 __stdcall GetWindowThreadProcessId(intptr hwnd, _Out_ uint32 *pid)'),
  cls: user32.func('int __stdcall GetClassNameW(intptr hwnd, void *text, int max)'),
  title: user32.func('int __stdcall GetWindowTextW(intptr hwnd, void *text, int max)'),
  rect: user32.func('bool __stdcall GetWindowRect(intptr hwnd, _Out_ RECT *rect)'),
  inside: user32.func('bool __stdcall ClientToScreen(intptr hwnd, _Inout_ POINT *point)'),
  ask: user32.func('intptr __stdcall SendMessageW(intptr hwnd, uint32 msg, uintptr w, intptr l)'),
  visible: user32.func('bool __stdcall IsWindowVisible(intptr hwnd)'),
  related: user32.func('intptr __stdcall GetWindow(intptr hwnd, uint32 which)'),
  front: user32.func('intptr __stdcall GetForegroundWindow()'),
  post: user32.func('bool __stdcall PostMessageW(intptr hwnd, uint32 msg, uintptr w, intptr l)'),
  cursor: user32.func('bool __stdcall SetCursorPos(int x, int y)'),
  mouse: user32.func('void __stdcall mouse_event(uint32 flags, uint32 dx, uint32 dy, int32 data, uintptr extra)'),
  key: user32.func('void __stdcall keybd_event(uint8 vk, uint8 scan, uint32 flags, uintptr extra)'),
};
const textOf = (f, hwnd) => {
  const b = Buffer.alloc(1024);
  return b.toString('utf16le', 0, f(hwnd, b, 512) * 2);
};
function look(hwnd) {
  const pid = [0];
  win.pid(hwnd, pid);
  const r = {};
  win.rect(hwnd, r);
  return { hwnd, pid: pid[0], cls: textOf(win.cls, hwnd), title: textOf(win.title, hwnd), visible: win.visible(hwnd), owner: Number(win.related(hwnd, 4)), x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top };
}
/** The windows on the screen, front to back. */
export function windows() {
  const all = [];
  for (let h = 0; (h = Number(win.next(0, h, null, null))) && all.length < 2000; ) all.push(look(h));
  return all.filter((w) => w.visible && w.width > 1 && w.height > 1);
}
export const mpvWindows = () => windows().filter((w) => w.cls === 'mpv');
/** The controls' window: the one mpv's owns. */
export const controlsWindow = () => {
  const m = mpvWindows()[0];
  return m && windows().find((w) => w.owner === m.hwnd);
};
/** The app's own window. Its title says which page is open: "Movies · Marquee". */
export const appWindow = () => windows().find((w) => w.cls.startsWith('Chrome_WidgetWin') && /(^| · )Marquee$/.test(w.title) && !w.owner);
/** Where the page starts on the screen (the window's own edges are around it). */
export const pageAt = (w) => {
  const p = { x: 0, y: 0 };
  win.inside(w.hwnd, p);
  return p;
};
/** What Windows does with the mouse there: 1 gives it to the page, 2 moves the window, others size it. */
export const under = (w, x, y) => Number(win.ask(w.hwnd, 0x0084, 0, (Math.round(y) << 16) | (Math.round(x) & 0xffff)));
export const front = () => look(Number(win.front()));
/** Closes a window as its close button does. */
export const closeWindow = (w) => win.post(w.hwnd, 0x0010, 0, 0);

const KEYS = { Backspace: 0x08, Tab: 0x09, Enter: 0x0d, Shift: 0x10, Ctrl: 0x11, Alt: 0x12, Escape: 0x1b, Space: 0x20, ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27, ArrowDown: 0x28, F4: 0x73, MediaStop: 0xb2, MediaPlayPause: 0xb3 };
/** Presses a key ("k", "Shift+ArrowLeft") on the keyboard: it goes to the window in front. */
export async function key(combo, held = 30) {
  const codes = combo.split('+').map((k) => KEYS[k] ?? k.toUpperCase().charCodeAt(0));
  const flags = (c) => (c >= 0x25 && c <= 0x28 ? 1 : 0);
  for (const c of codes) win.key(c, 0, flags(c), 0);
  await sleep(held);
  for (const c of codes.reverse()) win.key(c, 0, flags(c) | 2, 0);
  await sleep(50);
}
/** Holds a key down as a keyboard does: pressed again and again after half a second. */
export async function hold(name, ms) {
  const c = KEYS[name] ?? name.toUpperCase().charCodeAt(0);
  const flags = c >= 0x25 && c <= 0x28 ? 1 : 0;
  win.key(c, 0, flags, 0);
  await sleep(500);
  for (const end = Date.now() + ms - 500; Date.now() < end; await sleep(33)) win.key(c, 0, flags, 0);
  win.key(c, 0, flags | 2, 0);
  await sleep(50);
}
/** The mouse, in the screen's own points. */
export const mouse = {
  async to(x, y) {
    win.cursor(Math.round(x), Math.round(y));
    await sleep(30);
  },
  down: () => win.mouse(0x0002, 0, 0, 0, 0),
  up: () => win.mouse(0x0004, 0, 0, 0, 0),
  async click(x, y) {
    await mouse.to(x, y);
    mouse.down();
    await sleep(30);
    mouse.up();
    await sleep(30);
  },
  wheel: (notches) => win.mouse(0x0800, 0, 0, notches * 120, 0),
};

const shell = spawn('powershell.exe', ['-NoProfile', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-Command', '-'], { stdio: ['pipe', 'pipe', 'inherit'] });
running.push(shell);
let heard = '';
shell.stdout.on('data', (d) => (heard += d));
shell.stdin.write('Add-Type -AssemblyName System.Windows.Forms,System.Drawing\n');
let pictures = 0;
/** A picture of the whole screen, as it is now. */
export async function screen(name) {
  const file = path.join(OUT, `${String(++pictures).padStart(2, '0')}-${name}.png`);
  shell.stdin.write(
    `$b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Left,$b.Top,0,0,$i.Size); Write-Output 'taken ${name}'; $i.Save('${file}'); $g.Dispose(); $i.Dispose(); Write-Output 'saved ${name}'\n`,
  );
  if (!(await until(() => heard.includes(`taken ${name}`), 15_000, 15))) console.log(`     (no picture of ${name})`);
  return { file, saved: () => until(() => heard.includes(`saved ${name}`), 15_000) };
}
