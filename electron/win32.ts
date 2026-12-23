// The few Win32 calls the player needs, via koffi (prebuilt FFI, no compiler).
// Window handles are passed around as plain numbers (intptr).
// The DLLs are loaded on first use, so the rest of the app (sign-in, library,
// settings) also starts on macOS and Linux for development.
import koffi from 'koffi';

function bind() {
  const user32 = koffi.load('user32.dll');
  const shell32 = koffi.load('shell32.dll');
  const dwmapi = koffi.load('dwmapi.dll');
  // Struct types are registered by name and referenced in the signatures below.
  koffi.struct('MQ_RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
  koffi.struct('MQ_POINT', { x: 'int32', y: 'int32' });
  // A PROPVARIANT that holds a text (type 31, VT_LPWSTR). The rest of the real one is padding here.
  koffi.struct('MQ_TEXT', { type: 'uint16', a: 'uint16', b: 'uint16', c: 'uint16', text: 'str16', d: 'intptr' });
  return {
    FindWindowExW: user32.func('intptr __stdcall FindWindowExW(intptr parent, intptr after, str16 cls, str16 title)'),
    GetWindowThreadProcessId: user32.func('uint32 __stdcall GetWindowThreadProcessId(intptr hwnd, _Out_ uint32 *pid)'),
    GetClientRect: user32.func('bool __stdcall GetClientRect(intptr hwnd, _Out_ MQ_RECT *rect)'),
    ClientToScreen: user32.func('bool __stdcall ClientToScreen(intptr hwnd, _Inout_ MQ_POINT *pt)'),
    IsWindowVisible: user32.func('bool __stdcall IsWindowVisible(intptr hwnd)'),
    IsWindow: user32.func('bool __stdcall IsWindow(intptr hwnd)'),
    IsIconic: user32.func('bool __stdcall IsIconic(intptr hwnd)'),
    SetWindowLongPtrW: user32.func('intptr __stdcall SetWindowLongPtrW(intptr hwnd, int index, intptr value)'),
    ShowWindowAsync: user32.func('bool __stdcall ShowWindowAsync(intptr hwnd, int how)'),
    PostMessageW: user32.func('bool __stdcall PostMessageW(intptr hwnd, uint32 msg, intptr w, intptr l)'),
    GetForegroundWindow: user32.func('intptr __stdcall GetForegroundWindow()'),
    ExtractIconExW: shell32.func('uint32 __stdcall ExtractIconExW(str16 file, int index, _Out_ intptr *big, _Out_ intptr *small, uint32 count)'),
    DwmSetWindowAttribute: dwmapi.func('int32 __stdcall DwmSetWindowAttribute(intptr hwnd, uint32 what, const uint32 *value, uint32 size)'),
    SHGetPropertyStoreForWindow: shell32.func('int32 __stdcall SHGetPropertyStoreForWindow(intptr hwnd, const void *iid, _Out_ void **store)'),
    // IPropertyStore's own functions, by their place in its table.
    Release: { at: 2, is: koffi.proto('uint32 __stdcall MQ_Release(void *self)') },
    SetValue: { at: 6, is: koffi.proto('int32 __stdcall MQ_SetValue(void *self, const void *key, const MQ_TEXT *value)') },
    Commit: { at: 7, is: koffi.proto('int32 __stdcall MQ_Commit(void *self)') },
  };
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

/** Client area of a window in physical screen pixels, or null if gone/minimized. */
export function clientRect(hwnd: number): { x: number; y: number; width: number; height: number } | null {
  const { IsWindow, IsIconic, GetClientRect, ClientToScreen } = w32();
  if (!IsWindow(hwnd) || IsIconic(hwnd)) return null;
  const r: any = {};
  if (!GetClientRect(hwnd, r)) return null;
  const p: any = { x: 0, y: 0 };
  ClientToScreen(hwnd, p);
  return { x: p.x, y: p.y, width: r.right - r.left, height: r.bottom - r.top };
}

export const isWindow = (hwnd: number) => !!hwnd && !!w32().IsWindow(hwnd);
export const isVisible = (hwnd: number) => !!w32().IsWindowVisible(hwnd);

/** Makes `owner` own `hwnd`: it then always stays above the owner and hides when it's minimized. */
export function setOwner(hwnd: number, owner: number) {
  w32().SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, owner);
}

/** Takes a window off the screen at once, whatever its program is busy with. */
export const hideWindow = (hwnd: number) => void w32().ShowWindowAsync(hwnd, 0);

const WM_NCACTIVATE = 0x0086;

/** Draws a window's title bar as that of the window in use, or not. One that has the keyboard itself needs no telling. */
export function showInUse(hwnd: number, on: boolean) {
  if (Number(w32().GetForegroundWindow()) !== hwnd) w32().PostMessageW(hwnd, WM_NCACTIVATE, on ? 1 : 0, 0);
}

/**
 * Makes mpv's window look and act like one of Marquee's: a black title bar, Marquee's icon (taken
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
  const set = (what: number, value: number) => w32().DwmSetWindowAttribute(hwnd, what, [value], 4);
  set(20, 1); // light text and buttons on a dark title bar
  // Windows 11: its colours (0x00BBGGRR). Before that these do nothing.
  set(35, 0x00000000);
  set(36, 0x00eae8e8);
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
