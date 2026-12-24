// What the Mac checks (check.mjs) stand on, beside what every check does (../support/run.mjs): the app's own process,
// and the screen, keys and mouse through macOS itself, so what's tested is what a person would get.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import koffi from 'koffi';
import { OUT, running, sleep, startApp, until } from '../support/run.mjs';

export * from '../support/run.mjs';

const INSPECT_PORT = 9229;
/** Runs something in the app's main process, where `electron` is Electron. */
let ask;
let ws;
export const main = (expression) => ask(expression);
/** Lets go of it: Node doesn't end while a debugger holds on. */
export const letGo = () => ws.close();
/** Starts it with a keychain of its own making, or with macOS's (`keychain`). */
export async function startMac({ keychain, ...more } = {}) {
  const page = await startApp({ ...more, args: [`--inspect=${INSPECT_PORT}`, ...(keychain ? [] : ['--use-mock-keychain'])] });
  const [{ webSocketDebuggerUrl }] = await (await fetch(`http://127.0.0.1:${INSPECT_PORT}/json/list`)).json();
  ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((yes, no) => (ws.addEventListener('open', yes), ws.addEventListener('error', no)));
  let id = 0;
  const waiting = new Map();
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) (waiting.get(m.id)?.(m), waiting.delete(m.id));
  });
  ask = async (expression) => {
    const m = await new Promise((yes) => {
      waiting.set(++id, yes);
      const code = `(() => { const electron = process.mainModule.require('electron'); const win = electron.BrowserWindow.getAllWindows().find((w) => !w.getParentWindow()); return (${expression}); })()`;
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true, includeCommandLineAPI: true } }));
    });
    const d = m.result?.exceptionDetails;
    if (d) throw new Error(d.exception?.description ?? d.text);
    return m.result.result.value;
  };
  return page;
}

/** One of the window's own buttons (0 closes, 1 minimises, 2 is the green one): where its middle is on the screen, and whether it shows. */
export const windowButton = (n) =>
  main(`(() => {
    const koffi = process.mainModule.require('module').createRequire(electron.app.getAppPath() + '/package.json')('koffi');
    const Rect = (globalThis.CheckRect ??= koffi.struct('CheckRect', { x: 'double', y: 'double', w: 'double', h: 'double' }));
    const objc = koffi.load('/usr/lib/libobjc.A.dylib');
    const sel = objc.func('sel_registerName', 'void *', ['str']);
    const msg = (ret, args = []) => objc.func('objc_msgSend', ret, ['void *', 'void *', ...args]);
    const window = msg('void *')(koffi.decode(win.getNativeWindowHandle(), 'void *'), sel('window'));
    const button = msg('void *', ['int64'])(window, sel('standardWindowButton:'), ${n});
    const r = msg(Rect, [Rect, 'void *'])(button, sel('convertRect:toView:'), msg(Rect)(button, sel('bounds')), null);
    const w = win.getBounds();
    // AppKit counts from the bottom.
    return { x: Math.round(w.x + r.x + r.w / 2), y: Math.round(w.y + w.height - r.y - r.h / 2), shown: !msg('bool')(button, sel('isHiddenOrHasHiddenAncestor')) };
  })()`);

// ---------------------------------------------------------------- macOS: keys, mouse and screen

const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics');
koffi.struct('CGPoint', { x: 'double', y: 'double' });
const os = {
  key: cg.func('void *CGEventCreateKeyboardEvent(void *source, uint16 code, bool down)'),
  mouse: cg.func('void *CGEventCreateMouseEvent(void *source, uint32 type, CGPoint at, uint32 button)'),
  post: cg.func('void CGEventPost(uint32 tap, void *event)'),
  free: koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation').func('void CFRelease(void *what)'),
};
const send = (e) => (os.post(0, e), os.free(e));

/** Gives the screen the most room it can have, for as long as this runs: GitHub's Macs start with 1024 × 768. */
export function wideScreen() {
  const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
  const display = cg.func('uint32 CGMainDisplayID()')();
  const all = cg.func('void *CGDisplayCopyAllDisplayModes(uint32 display, void *options)')(display, null);
  const at = cf.func('void *CFArrayGetValueAtIndex(void *list, long i)');
  const width = cg.func('size_t CGDisplayModeGetWidth(void *mode)');
  const height = cg.func('size_t CGDisplayModeGetHeight(void *mode)');
  const modes = Array.from({ length: cf.func('long CFArrayGetCount(void *list)')(all) }, (_, i) => at(all, i)).map((mode) => ({ mode, w: Number(width(mode)), h: Number(height(mode)) }));
  const best = modes.filter((m) => m.w <= 1920 && m.h <= 1200).sort((a, b) => b.w * b.h - a.w * a.h)[0];
  const said = cg.func('int CGDisplaySetDisplayMode(uint32 display, void *mode, void *options)')(display, best.mode, null);
  return `${best.w} × ${best.h}${said ? ` (refused: ${said})` : ''}`;
}
const KEYS = { f: 3, Space: 49, Escape: 53, Enter: 36 };
/** Presses a key on the keyboard: it goes to the window in front. */
export async function key(name) {
  send(os.key(null, KEYS[name], true));
  await sleep(30);
  send(os.key(null, KEYS[name], false));
  await sleep(50);
}
/** The mouse, in the screen's own points. */
export const mouse = {
  async to(x, y) {
    send(os.mouse(null, 5, { x, y }, 0));
    await sleep(30);
  },
  async click(x, y) {
    await mouse.to(x, y);
    send(os.mouse(null, 1, { x, y }, 0));
    await sleep(40);
    send(os.mouse(null, 2, { x, y }, 0));
    await sleep(40);
  },
  /** Pulls what's at the first place to the second. */
  async drag([x, y], [toX, toY]) {
    await mouse.to(x, y);
    send(os.mouse(null, 1, { x, y }, 0));
    for (let i = 1; i <= 8; i++) {
      await sleep(30);
      send(os.mouse(null, 6, { x: x + ((toX - x) * i) / 8, y: y + ((toY - y) * i) / 8 }, 0));
    }
    await sleep(60);
    send(os.mouse(null, 2, { x: toX, y: toY }, 0));
    await sleep(40);
  },
};

let pictures = 0;
const next = (name, kind) => path.join(OUT, `${String(++pictures).padStart(2, '0')}-${name}.${kind}`);
/** A picture of the whole screen, as it is now. */
export async function screen(name) {
  const file = next(name, 'png');
  try {
    execFileSync('screencapture', ['-x', file], { timeout: 15_000 });
  } catch (e) {
    console.log(`     (no picture of ${name}: ${e.message})`);
  }
  return file;
}
/**
 * Films the whole screen for `seconds` while `what` happens. On GitHub's machines macOS's recorder now and then fails, and
 * goes on failing: then it's started anew and `what` happens again, so that ends where it began.
 */
export async function film(name, seconds, what, tries = 4) {
  const file = next(name, 'mov');
  const p = spawn('screencapture', ['-x', '-v', `-V${seconds}`, file], { stdio: ['ignore', 'inherit', 'inherit'] });
  running.push(p);
  const done = new Promise((r) => p.on('exit', r));
  // It takes a moment to begin.
  await sleep(1500);
  if (p.exitCode === null) await what();
  await done;
  if (await until(() => fs.statSync(file).size > 0, 3000)) return file;
  if (tries === 1) throw new Error(`macOS made no film of ${name}`);
  console.log(`     (no film of ${name}, so once more)`);
  spawnSync('killall', ['replayd']);
  await sleep(4000);
  return film(name, seconds, what, tries - 1);
}
