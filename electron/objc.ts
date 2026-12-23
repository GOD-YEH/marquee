// macOS: AppKit through the Objective-C runtime with koffi (already used on Windows), so no native module has to be
// compiled. Everything here runs on the main thread, as AppKit requires.
//
// koffi runs what it calls on a stack of its own, and V8 stops the app when JavaScript runs there. So nothing that makes
// Electron tell the page or this process something (a window getting the focus, or another size) is called directly:
// AppKit is asked to do it in a moment, from its own loop (`later`). What AppKit calls from that loop itself (`answer`)
// is on the usual stack, and may do anything.
import type { BrowserWindow } from 'electron';
import koffi from 'koffi';

export type Ptr = unknown;

/** AppKit's: y counts up from the bottom of the main screen. */
export interface NSRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** How far the edges are taken by something else, such as a MacBook's camera. */
export interface NSInsets {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

function bind() {
  const lib = koffi.load('/usr/lib/libobjc.A.dylib');
  const Rect = koffi.struct('MarqueeNSRect', { x: 'double', y: 'double', w: 'double', h: 'double' });
  const Point = koffi.struct('MarqueeNSPoint', { x: 'double', y: 'double' });
  const Insets = koffi.struct('MarqueeNSInsets', { top: 'double', left: 'double', bottom: 'double', right: 'double' });
  // objc_msgSend is called through a prototype matching each method's real signature (arm64 needs that).
  const msg = (ret: koffi.TypeSpec, args: koffi.TypeSpec[]) => lib.func('objc_msgSend', ret, ['void *', 'void *', ...args]);
  const cls: (name: string) => Ptr = lib.func('objc_getClass', 'void *', ['str']);
  const sel: (name: string) => Ptr = lib.func('sel_registerName', 'void *', ['str']);
  const addMethod = lib.func('class_addMethod', 'bool', ['void *', 'void *', 'void *', 'str']);
  const replaceMethod = lib.func('class_replaceMethod', 'void *', ['void *', 'void *', 'void *', 'str']);
  const implementation = lib.func('class_getMethodImplementation', 'void *', ['void *', 'void *']);

  const id: (obj: Ptr, sel: Ptr) => Ptr = msg('void *', []);
  const with1: (obj: Ptr, sel: Ptr, a: Ptr) => Ptr = msg('void *', ['void *']);
  const send: (obj: Ptr, sel: Ptr) => void = msg('void', []);
  const setObj: (obj: Ptr, sel: Ptr, v: Ptr) => void = msg('void', ['void *']);
  const long: (obj: Ptr, sel: Ptr) => number = msg('int64', []);
  const nth: (obj: Ptr, sel: Ptr, n: number) => Ptr = msg('void *', ['int64']);
  const yes: (obj: Ptr, sel: Ptr) => boolean = msg('bool', []);
  const answers: (obj: Ptr, sel: Ptr, name: Ptr) => boolean = msg('bool', ['void *']);
  const argument: (obj: Ptr, sel: Ptr, value: Buffer, at: number) => void = msg('void', ['void *', 'int64']);
  const perform: (obj: Ptr, sel: Ptr, what: Ptr, arg: Ptr, wait: boolean) => void = msg('void', ['void *', 'void *', 'bool']);
  const performAfter: (obj: Ptr, sel: Ptr, what: Ptr, arg: Ptr, seconds: number, modes: Ptr) => void = msg('void', ['void *', 'void *', 'double', 'void *']);
  const ofString: (cls: Ptr, sel: Ptr, s: string) => Ptr = msg('void *', ['str']);
  const ofDouble: (cls: Ptr, sel: Ptr, n: number) => Ptr = msg('void *', ['double']);
  const ofRect: (cls: Ptr, sel: Ptr, r: NSRect) => Ptr = msg('void *', [Rect]);
  const ofPoint: (cls: Ptr, sel: Ptr, p: { x: number; y: number }) => Ptr = msg('void *', [Point]);

  const string = (s: string) => ofString(cls('NSString'), sel('stringWithUTF8String:'), s);
  const list = (items: Ptr[]) => {
    const all = id(cls('NSMutableArray'), sel('array'));
    for (const x of items) setObj(all, sel('addObject:'), x);
    return all;
  };

  /** `[obj name: …]`, still to be made. */
  const prepared = (obj: Ptr, name: string, ...args: Buffer[]) => {
    const call = with1(cls('NSInvocation'), sel('invocationWithMethodSignature:'), with1(obj, sel('methodSignatureForSelector:'), sel(name)));
    setObj(call, sel('setTarget:'), obj);
    setObj(call, sel('setSelector:'), sel(name));
    // The first two are the object and the method.
    args.forEach((a, i) => argument(call, sel('setArgument:atIndex:'), a, i + 2));
    // It keeps the object until then, should its window close first.
    send(call, sel('retainArguments'));
    return call;
  };
  /** Has AppKit make a prepared call from its own loop, after so many seconds. */
  const made = (call: Ptr, after: number) =>
    after
      ? performAfter(call, sel('performSelector:withObject:afterDelay:inModes:'), sel('invoke'), null, after, list([string('kCFRunLoopCommonModes')]))
      : perform(call, sel('performSelectorOnMainThread:withObject:waitUntilDone:'), sel('invoke'), null, false);
  const later = (obj: Ptr, name: string, ...args: Buffer[]) => made(prepared(obj, name, ...args), 0);

  return {
    cls,
    sel,
    id,
    with1,
    initRect: msg('void *', [Rect]) as (obj: Ptr, sel: Ptr, r: NSRect) => Ptr,
    rect: msg(Rect, []) as (obj: Ptr, sel: Ptr) => NSRect,
    insets: msg(Insets, []) as (obj: Ptr, sel: Ptr) => NSInsets,
    long,
    double: msg('double', []) as (obj: Ptr, sel: Ptr) => number,
    /** What a method that takes a number gives. */
    nth,
    /** The view right inside `view` that is of a class, if there is one. */
    inside(view: Ptr, className: string): Ptr {
      const views = id(view, sel('subviews'));
      const of = cls(className);
      for (let i = 0, n = Number(long(views, sel('count'))); of && i < n; i++) {
        const v = nth(views, sel('objectAtIndex:'), i);
        if (answers(v, sel('isKindOfClass:'), of)) return v;
      }
      return null;
    },
    /** What it says to a question. */
    is: (obj: Ptr, name: string) => yes(obj, sel(name)),
    /** Whether it has a method of that name: for what's only there from some macOS on. */
    has: ((obj: Ptr, name: string) => answers(obj, sel('respondsToSelector:'), sel(name))) as (obj: Ptr, name: string) => boolean,
    setRect: msg('void', [Rect]) as (obj: Ptr, sel: Ptr, r: NSRect) => void,
    setDouble: msg('void', ['double']) as (obj: Ptr, sel: Ptr, v: number) => void,
    setLong: msg('void', ['int64']) as (obj: Ptr, sel: Ptr, v: number) => void,
    setBool: msg('void', ['bool']) as (obj: Ptr, sel: Ptr, v: boolean) => void,
    setObj,
    send,
    rgba: msg('void *', ['double', 'double', 'double', 'double']) as (cls: Ptr, sel: Ptr, r: number, g: number, b: number, a: number) => Ptr,

    // What AppKit takes instead of a string, a number, a rectangle, a point and a list.
    string,
    number: (n: number) => ofDouble(cls('NSNumber'), sel('numberWithDouble:'), n),
    rectangle: (r: NSRect) => ofRect(cls('NSValue'), sel('valueWithRect:'), r),
    point: (x: number, y: number) => ofPoint(cls('NSValue'), sel('valueWithPoint:'), { x, y }),
    list,

    /** The screen stays as it is from `hold` to `release`, for a second at most: then macOS goes on by itself. */
    ...holding(),

    /** `[obj name: …]`, made by AppKit from its own loop in a moment. `args` are the bytes of each argument. */
    later,
    /**
     * The same for several calls, made in one go, without AppKit's loop in between: what they change is on the screen at
     * once, together with what the page draws for it. (A window's new size is on its way as soon as it's set, and takes
     * along what has been changed by then: it's best the last.) `ms`: not at once, but after that long.
     */
    together(calls: [obj: Ptr, name: string, ...args: Buffer[]][], ms = 0) {
      const transaction = cls('CATransaction');
      const all = [prepared(transaction, 'begin'), ...calls.map((c) => prepared(...c)), prepared(transaction, 'commit'), prepared(transaction, 'flush')];
      made(prepared(list(all), 'makeObjectsPerformSelector:', ptrBytes(sel('invoke'))), ms / 1000);
    },

    /**
     * Has the objects of a class answer to `name` with `fn`, unless the class has an answer of its own. `types` says what
     * it takes and gives, as in Objective-C's runtime: `@` an object, `:` a method's name, `d` a double, `v` nothing. The
     * first two are the object and the name.
     */
    answer(className: string, name: string, types: string, fn: (...args: any[]) => unknown) {
      const of = cls(className);
      if (!of) return false;
      const ctype: Record<string, string> = { '@': 'void *', ':': 'void *', d: 'double', v: 'void' };
      const [ret, ...args] = [...types].map((t) => ctype[t]);
      return !!addMethod(of, sel(name), koffi.register(fn, koffi.pointer(koffi.proto(null, ret, args))), types);
    },
    /** What `from` does for `name`, under another name too: for a class that has its own answer to that one from now on. */
    keep(className: string, as: string, from: string, name: string, types: string) {
      const of = cls(className);
      return !!of && !!addMethod(of, sel(as), implementation(cls(from), sel(name)), types);
    },
    /** To `name` the objects of a class answer what `from` answers to `other`, in place of their own answer. */
    replace(className: string, name: string, from: string, other: string, types: string) {
      const of = cls(className);
      if (of) replaceMethod(of, sel(name), implementation(cls(from), sel(other)), types);
    },
  };
}

let runtime: ReturnType<typeof bind> | null | undefined;

/** SkyLight is what AppKit itself puts windows on the screen with. It isn't public, so it may not be there one day. */
function holding() {
  const none = { hold: () => undefined, release: () => undefined };
  try {
    const sky = koffi.load('/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight');
    const us = sky.func('int SLSMainConnectionID()');
    const [hold, release] = [sky.func('int SLSDisableUpdate(int us)'), sky.func('int SLSReenableUpdate(int us)')];
    return { hold: () => void hold(us()), release: () => void release(us()) };
  } catch {
    return none;
  }
}

/** The Objective-C runtime, or null on other systems. */
export function objc() {
  if (runtime !== undefined) return runtime;
  runtime = null;
  if (process.platform !== 'darwin') return runtime;
  try {
    runtime = bind();
  } catch (e) {
    console.warn('AppKit can’t be reached:', e);
  }
  return runtime;
}

/** The NSWindow of a window. */
export const nsWindow = (w: BrowserWindow): Ptr => {
  const r = objc()!;
  return r.id(koffi.decode(w.getNativeWindowHandle(), 'void *'), r.sel('window'));
};
/** Whether two pointers are the same object. */
export const same = (a: Ptr, b: Ptr) => !!a && !!b && koffi.address(a) === koffi.address(b);

// Arguments, as bytes, for `later`.
export const ptrBytes = (p: Ptr) => longBytes(koffi.address(p));
export const rectBytes = (r: NSRect) => Buffer.from(new Float64Array([r.x, r.y, r.w, r.h]).buffer);
export const doubleBytes = (n: number) => Buffer.from(new Float64Array([n]).buffer);
export const longBytes = (n: number | bigint) => Buffer.from(new BigInt64Array([BigInt(n)]).buffer);
export const boolBytes = (on: boolean) => Buffer.from([on ? 1 : 0]);

/** Has macOS end this process in so many seconds, whatever it's doing then. If it has ended by itself, nothing. */
export const endIn = (seconds: number): void => void koffi.load('/usr/lib/libSystem.B.dylib').func('alarm', 'uint', ['uint'])(seconds);
