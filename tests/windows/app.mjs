// What the Windows checks (check.mjs) stand on, beside what every check does (../support/run.mjs): mpv over its pipe,
// and the screen, keys and mouse through Windows itself, so what's tested is what a person would get.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import koffi from 'koffi';
import { OUT, running, sleep, until } from '../support/run.mjs';

export * from '../support/run.mjs';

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
  client: user32.func('bool __stdcall GetClientRect(intptr hwnd, _Out_ RECT *rect)'),
  inside: user32.func('bool __stdcall ClientToScreen(intptr hwnd, _Inout_ POINT *point)'),
  zoomed: user32.func('bool __stdcall IsZoomed(intptr hwnd)'),
  iconic: user32.func('bool __stdcall IsIconic(intptr hwnd)'),
  show: user32.func('bool __stdcall ShowWindowAsync(intptr hwnd, int how)'),
  ask: user32.func('intptr __stdcall SendMessageW(intptr hwnd, uint32 msg, uintptr w, intptr l)'),
  visible: user32.func('bool __stdcall IsWindowVisible(intptr hwnd)'),
  related: user32.func('intptr __stdcall GetWindow(intptr hwnd, uint32 which)'),
  front: user32.func('intptr __stdcall GetForegroundWindow()'),
  post: user32.func('bool __stdcall PostMessageW(intptr hwnd, uint32 msg, uintptr w, intptr l)'),
  cursor: user32.func('bool __stdcall SetCursorPos(int x, int y)'),
  setting: user32.func('bool __stdcall SystemParametersInfoW(uint32 what, uint32 value, void *more, uint32 how)'),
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
/** What a window has inside its frame. */
export const inside = (w) => {
  const r = {};
  win.client(w.hwnd, r);
  return { ...pageAt(w), width: r.right, height: r.bottom };
};
/** Windows shows a window while it's dragged, as on any PC. Server versions only draw its outline. */
export const dragWhole = () => win.setting(0x0025, 1, null, 0);
export const isMaximized = (w) => win.zoomed(w.hwnd);
export const isMinimized = (w) => win.iconic(w.hwnd);
/** Brings a window back as its button on the taskbar does. */
export const restore = (w) => win.show(w.hwnd, 9);
/** What Windows does with the mouse there: 1 gives it to the page, 2 moves the window, others size it. */
export const under = (w, x, y) => Number(win.ask(w.hwnd, 0x0084, 0, (Math.round(y) << 16) | (Math.round(x) & 0xffff)));
export const front = () => look(Number(win.front()));
/** Closes a window as its close button does. */
export const closeWindow = (w) => win.post(w.hwnd, 0x0010, 0, 0);

const KEYS = { Win: 0x5b, Backspace: 0x08, Delete: 0x2e, Tab: 0x09, Enter: 0x0d, Shift: 0x10, Ctrl: 0x11, Alt: 0x12, Escape: 0x1b, Space: 0x20, ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27, ArrowDown: 0x28, F4: 0x73, MediaStop: 0xb2, MediaPlayPause: 0xb3 };
/** Presses a key ("k", "Shift+ArrowLeft") on the keyboard: it goes to the window in front. `apart`: so long after each other. */
export async function key(combo, held = 30, apart = 0) {
  const codes = combo.split('+').map((k) => KEYS[k] ?? k.toUpperCase().charCodeAt(0));
  const flags = (c) => ((c >= 0x25 && c <= 0x28) || c === KEYS.Delete ? 1 : 0);
  for (const c of codes) {
    win.key(c, 0, flags(c), 0);
    if (apart) await sleep(apart);
  }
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
/** Does something while a key is held down. */
export async function holding(name, what) {
  win.key(KEYS[name], 0, 0, 0);
  await sleep(30);
  try {
    await what();
  } finally {
    win.key(KEYS[name], 0, 2, 0);
  }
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
  async rightClick(x, y) {
    await mouse.to(x, y);
    win.mouse(0x0008, 0, 0, 0, 0);
    await sleep(30);
    win.mouse(0x0010, 0, 0, 0, 0);
    await sleep(30);
  },
  /**
   * Drags from a place by so much, in small steps as a hand does. Says how `follower` kept to its place over `leader`
   * on the way: how far off it was at most, for which share of the time, and for how long at a stretch.
   */
  async drag([x, y], [dx, dy], leader, follower, steps = 30) {
    const at = (w) => {
      const r = {};
      win.rect(w.hwnd, r);
      return [r.left, r.top, r.right, r.bottom];
    };
    const apart = () => at(follower).map((v, i, f) => v - at(leader)[i]);
    await mouse.to(x, y);
    await sleep(80);
    const first = apart();
    const seen = { most: 0, off: 0, all: 0, longest: 0 };
    let since = 0;
    mouse.down();
    await sleep(40);
    // A hand sets off slowly, and a busy machine needs that: what takes hold of the window asks where the pointer is.
    for (let i = 1; i <= 6; i++) {
      win.cursor(Math.round(x + Math.sign(dx) * i), Math.round(y + Math.sign(dy) * i));
      await sleep(30);
    }
    for (let i = 1; i <= steps; i++) {
      win.cursor(Math.round(x + (dx * i) / steps), Math.round(y + (dy * i) / steps));
      for (const end = performance.now() + 16; performance.now() < end; ) {
        const by = Math.max(...apart().map((v, n) => Math.abs(v - first[n])));
        seen.all++;
        if (!by) since = 0;
        else {
          seen.off++;
          since ||= performance.now();
          seen.most = Math.max(seen.most, by);
          seen.longest = Math.max(seen.longest, performance.now() - since);
        }
      }
      await sleep(1);
    }
    await sleep(60);
    mouse.up();
    await sleep(400);
    return `${seen.most} points off at most, ${Math.round((seen.off / seen.all) * 100)} % of the time, ${seen.longest.toFixed(1)} ms at a stretch`;
  },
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
