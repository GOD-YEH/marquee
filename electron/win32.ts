// The few Win32 calls the player needs, via koffi (prebuilt FFI, no compiler).
// Window handles are passed around as plain numbers (intptr).
import koffi from 'koffi';

const user32 = koffi.load('user32.dll');

// Struct types are registered by name and referenced in the signatures below.
koffi.struct('MQ_RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
koffi.struct('MQ_POINT', { x: 'int32', y: 'int32' });

const FindWindowExW = user32.func('intptr __stdcall FindWindowExW(intptr parent, intptr after, str16 cls, str16 title)');
const GetWindowThreadProcessId = user32.func('uint32 __stdcall GetWindowThreadProcessId(intptr hwnd, _Out_ uint32 *pid)');
const GetClientRect = user32.func('bool __stdcall GetClientRect(intptr hwnd, _Out_ MQ_RECT *rect)');
const ClientToScreen = user32.func('bool __stdcall ClientToScreen(intptr hwnd, _Inout_ MQ_POINT *pt)');
const IsWindow = user32.func('bool __stdcall IsWindow(intptr hwnd)');
const IsIconic = user32.func('bool __stdcall IsIconic(intptr hwnd)');
const SetWindowLongPtrW = user32.func('intptr __stdcall SetWindowLongPtrW(intptr hwnd, int index, intptr value)');
const GWLP_HWNDPARENT = -8;

/** Finds the top-level window with class `cls` owned by process `pid` (0 if none yet). */
export function findWindowByPid(cls: string, pid: number): number {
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
  if (!IsWindow(hwnd) || IsIconic(hwnd)) return null;
  const r: any = {};
  if (!GetClientRect(hwnd, r)) return null;
  const p: any = { x: 0, y: 0 };
  ClientToScreen(hwnd, p);
  return { x: p.x, y: p.y, width: r.right - r.left, height: r.bottom - r.top };
}

export const isWindow = (hwnd: number) => !!hwnd && !!IsWindow(hwnd);

/** Makes `owner` own `hwnd`: it then always stays above the owner and hides when it's minimized. */
export function setOwner(hwnd: number, owner: number) {
  SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, owner);
}

export function handleOf(buf: Buffer): number {
  return Number(buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0)));
}
