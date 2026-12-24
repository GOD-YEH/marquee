// The few Win32 calls the player needs, via koffi (prebuilt FFI, no compiler).
// Window handles are passed around as plain numbers (intptr).
// The DLLs are loaded on first use, so the rest of the app (sign-in, library,
// settings) also starts on macOS and Linux for development.
import koffi from 'koffi';
import type { Grip } from './types';

function bind() {
  const user32 = koffi.load('user32.dll');
  const shell32 = koffi.load('shell32.dll');
  const dwmapi = koffi.load('dwmapi.dll');
  // Struct types are registered by name and referenced in the signatures below.
  koffi.struct('MQ_RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
  koffi.struct('MQ_POINT', { x: 'int32', y: 'int32' });
  const heard = koffi.proto('void __stdcall MQ_WinEvent(intptr hook, uint32 event, intptr hwnd, int32 object, int32 child, uint32 thread, uint32 time)');
  // A PROPVARIANT that holds a text (type 31, VT_LPWSTR). The rest of the real one is padding here.
  koffi.struct('MQ_TEXT', { type: 'uint16', a: 'uint16', b: 'uint16', c: 'uint16', text: 'str16', d: 'intptr' });
  return {
    FindWindowExW: user32.func('intptr __stdcall FindWindowExW(intptr parent, intptr after, str16 cls, str16 title)'),
    GetWindowThreadProcessId: user32.func('uint32 __stdcall GetWindowThreadProcessId(intptr hwnd, _Out_ uint32 *pid)'),
    GetClientRect: user32.func('bool __stdcall GetClientRect(intptr hwnd, _Out_ MQ_RECT *rect)'),
    GetWindowRect: user32.func('bool __stdcall GetWindowRect(intptr hwnd, _Out_ MQ_RECT *rect)'),
    ClientToScreen: user32.func('bool __stdcall ClientToScreen(intptr hwnd, _Inout_ MQ_POINT *pt)'),
    IsWindowVisible: user32.func('bool __stdcall IsWindowVisible(intptr hwnd)'),
    IsWindow: user32.func('bool __stdcall IsWindow(intptr hwnd)'),
    IsIconic: user32.func('bool __stdcall IsIconic(intptr hwnd)'),
    IsZoomed: user32.func('bool __stdcall IsZoomed(intptr hwnd)'),
    IsWindowArranged: ifThere(() => user32.func('bool __stdcall IsWindowArranged(intptr hwnd)')),
    ReleaseCapture: user32.func('bool __stdcall ReleaseCapture()'),
    GetWindowLongPtrW: user32.func('intptr __stdcall GetWindowLongPtrW(intptr hwnd, int index)'),
    SetWindowLongPtrW: user32.func('intptr __stdcall SetWindowLongPtrW(intptr hwnd, int index, intptr value)'),
    ShowWindowAsync: user32.func('bool __stdcall ShowWindowAsync(intptr hwnd, int how)'),
    PostMessageW: user32.func('bool __stdcall PostMessageW(intptr hwnd, uint32 msg, intptr w, intptr l)'),
    GetForegroundWindow: user32.func('intptr __stdcall GetForegroundWindow()'),
    SetForegroundWindow: user32.func('bool __stdcall SetForegroundWindow(intptr hwnd)'),
    GetAsyncKeyState: user32.func('int16 __stdcall GetAsyncKeyState(int key)'),
    GetSystemMetrics: user32.func('int __stdcall GetSystemMetrics(int which)'),
    GetGUIThreadInfo: user32.func('bool __stdcall GetGUIThreadInfo(uint32 thread, void *info)'),
    WinEvent: koffi.pointer(heard),
    SetWinEventHook: user32.func('intptr __stdcall SetWinEventHook(uint32 from, uint32 to, intptr module, MQ_WinEvent *heard, uint32 pid, uint32 thread, uint32 how)'),
    UnhookWinEvent: user32.func('bool __stdcall UnhookWinEvent(intptr hook)'),
    ExtractIconExW: shell32.func('uint32 __stdcall ExtractIconExW(str16 file, int index, _Out_ intptr *big, _Out_ intptr *small, uint32 count)'),
    DwmSetWindowAttribute: dwmapi.func('int32 __stdcall DwmSetWindowAttribute(intptr hwnd, uint32 what, const uint32 *value, uint32 size)'),
    SHGetPropertyStoreForWindow: shell32.func('int32 __stdcall SHGetPropertyStoreForWindow(intptr hwnd, const void *iid, _Out_ void **store)'),
    // IPropertyStore's own functions, by their place in its table.
    Release: { at: 2, is: koffi.proto('uint32 __stdcall MQ_Release(void *self)') },
    SetValue: { at: 6, is: koffi.proto('int32 __stdcall MQ_SetValue(void *self, const void *key, const MQ_TEXT *value)') },
    Commit: { at: 7, is: koffi.proto('int32 __stdcall MQ_Commit(void *self)') },
  };
}

/** A function that some versions of Windows don't have. */
function ifThere<T>(find: () => T): T | undefined {
  try {
    return find();
  } catch {
    return undefined;
  }
}

let fns: ReturnType<typeof bind> | undefined;
const w32 = () => (fns ??= bind());
const GWLP_HWNDPARENT = -8;

/** Finds the top-level window with class `cls` owned by process `pid` (0 if none yet). */
export function findWindowByPid(cls: string, pid: number): number {
  const { FindWindowExW, GetWindowThreadProcessId } = w32();
  let h = 0;
  for (let i = 0; i < 500; i++) {
    h = Number(FindWindowExW(0, h, cls, null));
    if (!h) return 0;
    const out = [0];
    GetWindowThreadProcessId(h, out);
    if (out[0] === pid) return h;
  }
  return 0;
}

/** Client area of a window in physical screen pixels, and how the window stands. Null if gone/minimized. */
export function placeOf(hwnd: number) {
  const { IsWindow, IsIconic, IsZoomed, IsWindowArranged, GetClientRect, GetWindowRect, ClientToScreen } = w32();
  if (!IsWindow(hwnd) || IsIconic(hwnd)) return null;
  const r: any = {};
  const all: any = {};
  if (!GetClientRect(hwnd, r) || !GetWindowRect(hwnd, all)) return null;
  const p: any = { x: 0, y: 0 };
  ClientToScreen(hwnd, p);
  const edge = p.x - all.left;
  return {
    x: p.x as number,
    y: p.y as number,
    width: (r.right - r.left) as number,
    height: (r.bottom - r.top) as number,
    maximized: !!IsZoomed(hwnd),
    /** Windows keeps an edge of its own at its sides, out of sight: that's where it's sized. */
    edged: edge > 0,
    /** It has a title bar, which is over 20 points high. Without one there's no more at the top than at the sides. */
    titled: p.y - all.top > edge + 12,
    /** It has been snapped to a part of the screen. */
    arranged: !!IsWindowArranged?.(hwnd),
  };
}

const EVENT_OBJECT_LOCATIONCHANGE = 0x800b;

/** Calls `moved` as soon as Windows has moved or sized a window, another program's too. Gives what ends that. */
export function onMoved(hwnd: number, moved: () => void): () => void {
  const { WinEvent, SetWinEventHook, UnhookWinEvent, GetWindowThreadProcessId } = w32();
  const pid = [0];
  const thread = GetWindowThreadProcessId(hwnd, pid);
  const heard = koffi.register((_hook: unknown, _event: number, which: unknown, object: number) => {
    if (!object && Number(which) === hwnd) moved();
  }, WinEvent);
  const hook = Number(SetWinEventHook(EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_LOCATIONCHANGE, 0, heard, pid[0], thread, 0));
  return () => {
    if (hook) UnhookWinEvent(hook);
    // It may be what this is called from.
    setTimeout(() => koffi.unregister(heard), 1000);
  };
}

export const isWindow = (hwnd: number) => !!hwnd && !!w32().IsWindow(hwnd);
export const isVisible = (hwnd: number) => !!w32().IsWindowVisible(hwnd);

/** Makes `owner` own `hwnd`: it then always stays above the owner and hides when it's minimized. */
export function setOwner(hwnd: number, owner: number) {
  w32().SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, owner);
}

const GWL_EXSTYLE = -20;
const WS_EX_LAYERED = 0x80000;

/** Whether the mouse goes through a see-through window of ours wherever nothing is drawn on it. That's how Chromium makes them where it can't draw with the graphics card. */
export const letsThrough = (hwnd: number) => !!(Number(w32().GetWindowLongPtrW(hwnd, GWL_EXSTYLE)) & WS_EX_LAYERED);

/** Takes a window off the screen at once, whatever its program is busy with. */
export const hideWindow = (hwnd: number) => void w32().ShowWindowAsync(hwnd, 0);

const WM_NCACTIVATE = 0x0086;

/** Draws a window's frame as that of the window in use, or not. One that has the keyboard itself needs no telling. */
export function showInUse(hwnd: number, on: boolean) {
  if (Number(w32().GetForegroundWindow()) !== hwnd) w32().PostMessageW(hwnd, WM_NCACTIVATE, on ? 1 : 0, 0);
}

const WM_SYSCOMMAND = 0x0112;
const WM_NCLBUTTONDOWN = 0x00a1;
/** What the buttons of a title bar send, and the parts of a frame, as Windows counts them. */
const SC = { minimize: 0xf020, maximize: 0xf030, restore: 0xf120, close: 0xf060 };
const HIT: Record<Grip, number> = { bar: 2, w: 10, e: 11, n: 12, nw: 13, ne: 14, s: 15, sw: 16, se: 17 };

/** Does what a button of a window's title bar would. */
export const systemCommand = (hwnd: number, what: keyof typeof SC) => void w32().PostMessageW(hwnd, WM_SYSCOMMAND, SC[what], 0);

/**
 * Hands `hwnd` the mouse, which one of our windows has with its button down, as if it had been pressed on that part of
 * its own frame. From there Windows moves or sizes it, with all that goes with that: snapping, restoring, shaking.
 */
export function grab(hwnd: number, by: Grip) {
  const { GetSystemMetrics, GetAsyncKeyState, ReleaseCapture, PostMessageW } = w32();
  // With the button up again already, the window would hang on the mouse until the next click. Which one it is, is
  // the person's choice (SM_SWAPBUTTON).
  if (!HIT[by] || GetAsyncKeyState(GetSystemMetrics(23) ? 2 : 1) >= 0) return;
  ReleaseCapture();
  PostMessageW(hwnd, WM_NCLBUTTONDOWN, HIT[by], 0);
}

/** Gives a window the keyboard. Only for the program that has it. */
export const toFront = (hwnd: number) => void w32().SetForegroundWindow(hwnd);

const WINDOWS_KEYS = [0x5b, 0x5c];
/** What a thread may be busy with: moving or sizing a window, or a menu (GUITHREADINFO). */
const BUSY = 0x1e;

/** Whether a window has the keyboard and nothing is going on with it: Windows isn't moving it or showing its menu, and no Windows key is down. */
export function idleInFront(hwnd: number) {
  const { GetForegroundWindow, GetAsyncKeyState, GetWindowThreadProcessId, GetGUIThreadInfo } = w32();
  if (Number(GetForegroundWindow()) !== hwnd || WINDOWS_KEYS.some((k) => GetAsyncKeyState(k) < 0)) return false;
  const info = Buffer.alloc(72);
  info.writeUInt32LE(info.length);
  return !GetGUIThreadInfo(GetWindowThreadProcessId(hwnd, [0]), info) || !(info.readUInt32LE(4) & BUSY);
}

/**
 * Makes mpv's window look and act like one of Marquee's: a dark frame, Marquee's icon (taken
 * from the program `exe`), and one taskbar button for both.
 */
export function dressWindow(hwnd: number, exe: string, appId: string) {
  for (const part of [darkFrame, (h: number) => marqueeIcon(h, exe), (h: number) => taskbarGroup(h, appId)]) {
    try {
      part(hwnd);
    } catch (e) {
      console.error('The player’s window couldn’t be dressed:', e);
    }
  }
}

function darkFrame(hwnd: number) {
  w32().DwmSetWindowAttribute(hwnd, 20, [1], 4);
}

const WM_SETICON = 0x0080;
let icons: { big: number; small: number } | undefined;

function marqueeIcon(hwnd: number, exe: string) {
  const { ExtractIconExW, PostMessageW } = w32();
  if (!icons) {
    const big = [0];
    const small = [0];
    ExtractIconExW(exe, 0, big, small, 1);
    icons = { big: Number(big[0]), small: Number(small[0]) };
  }
  if (icons.small) PostMessageW(hwnd, WM_SETICON, 0, icons.small);
  if (icons.big) PostMessageW(hwnd, WM_SETICON, 1, icons.big);
}

const IID_PROPERTY_STORE = guid('886d8eeb-8cf2-4446-8d02-cdba1dbdcf99');
/** System.AppUserModel.ID: windows with the same one share a taskbar button. */
const APP_USER_MODEL_ID = Buffer.concat([guid('9f4c2855-9f79-4b39-a8d0-e1d42de1d5f3'), Buffer.from([5, 0, 0, 0])]);

function taskbarGroup(hwnd: number, appId: string) {
  const { SHGetPropertyStoreForWindow, SetValue, Commit, Release } = w32();
  const out: unknown[] = [null];
  const failed = (r: number) => r < 0 && new Error(`0x${(r >>> 0).toString(16)}`);
  let error = failed(SHGetPropertyStoreForWindow(hwnd, IID_PROPERTY_STORE, out));
  if (error) throw error;
  const store = out[0];
  const table = koffi.decode(koffi.decode(store, 'void *'), 'void *', 8);
  const call = (fn: { at: number; is: koffi.IKoffiCType }, ...args: unknown[]) => koffi.call(table[fn.at], fn.is, store, ...args);
  error = failed(call(SetValue, APP_USER_MODEL_ID, { type: 31, a: 0, b: 0, c: 0, text: appId, d: 0 })) || failed(call(Commit));
  call(Release);
  if (error) throw error;
}

/** A GUID as Windows keeps it in memory: the first three parts back to front. */
function guid(text: string): Buffer {
  const b = Buffer.from(text.replace(/-/g, ''), 'hex');
  b.subarray(0, 4).reverse();
  b.subarray(4, 6).reverse();
  b.subarray(6, 8).reverse();
  return b;
}

export function handleOf(buf: Buffer): number {
  return Number(buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0)));
}
