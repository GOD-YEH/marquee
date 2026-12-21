// macOS 26 and later: real Liquid Glass (AppKit's NSGlassEffectView) behind the player's controls.
//
// The Mac app's video plays in the main page. While it plays, the controls are drawn in a second,
// transparent window just above it (macControls.ts). The NSGlassEffectViews, one per glass control,
// sit in the main window over the video, so the system glass bends and blurs the video itself, and
// the controls window draws the controls on top of the glass.
//
// They can't share one window: since Electron 35 a window draws all its web pages into a single
// layer at the bottom of the window, so a native view placed anywhere in it lands above every page,
// the controls included (that drew the controls' contents twice, through and around the glass).
//
// AppKit is reached through the Objective-C runtime with koffi (already used on Windows), so no
// native module has to be compiled. Everything here runs on the main thread, as AppKit requires.
import type { BrowserWindow } from 'electron';
import koffi from 'koffi';
import type { GlassRect } from './types';

type Ptr = unknown;

interface Runtime {
  cls: (name: string) => Ptr;
  sel: (name: string) => Ptr;
  className: (obj: Ptr) => string;
  id: (obj: Ptr, sel: Ptr) => Ptr;
  idAt: (obj: Ptr, sel: Ptr, i: number) => Ptr;
  count: (obj: Ptr, sel: Ptr) => number | bigint;
  initRect: (obj: Ptr, sel: Ptr, r: Rect) => Ptr;
  setRect: (obj: Ptr, sel: Ptr, r: Rect) => void;
  setDouble: (obj: Ptr, sel: Ptr, v: number) => void;
  setLong: (obj: Ptr, sel: Ptr, v: number) => void;
  setBool: (obj: Ptr, sel: Ptr, v: boolean) => void;
  setObj: (obj: Ptr, sel: Ptr, v: Ptr) => void;
  send: (obj: Ptr, sel: Ptr) => void;
  rgba: (cls: Ptr, sel: Ptr, r: number, g: number, b: number, a: number) => Ptr;
}
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

let rt: Runtime | null | undefined;

/** The Objective-C runtime, or null where there's no NSGlassEffectView (other systems, macOS before 26). */
function runtime(): Runtime | null {
  if (rt !== undefined) return rt;
  rt = null;
  if (process.platform !== 'darwin') return rt;
  try {
    const objc = koffi.load('/usr/lib/libobjc.A.dylib');
    const NSRect = koffi.struct('MarqueeNSRect', { x: 'double', y: 'double', w: 'double', h: 'double' });
    // objc_msgSend is called through a prototype matching each method's real signature (arm64 needs that).
    const msg = (ret: string | koffi.IKoffiCType, args: (string | koffi.IKoffiCType)[]) => objc.func('objc_msgSend', ret, ['void *', 'void *', ...args]);
    const cls = objc.func('objc_getClass', 'void *', ['str']);
    if (!cls('NSGlassEffectView')) return rt;
    rt = {
      cls,
      sel: objc.func('sel_registerName', 'void *', ['str']),
      className: objc.func('object_getClassName', 'str', ['void *']),
      id: msg('void *', []),
      idAt: msg('void *', ['uint64']),
      count: msg('uint64', []),
      initRect: msg('void *', [NSRect]),
      setRect: msg('void', [NSRect]),
      setDouble: msg('void', ['double']),
      setLong: msg('void', ['int64']),
      setBool: msg('void', ['bool']),
      setObj: msg('void', ['void *']),
      send: msg('void', []),
      rgba: msg('void *', ['double', 'double', 'double', 'double']),
    };
  } catch (e) {
    console.warn('Liquid Glass unavailable:', e);
    rt = null;
  }
  return rt;
}

export const glassAvailable = () => !!runtime();

/**
 * Makes `win` the main window again, leaving the keyboard where it is. While a video plays, the
 * player's controls window (macControls.ts) takes the keyboard, and AppKit makes the key window the
 * main one too, which greys out the video window's close, minimise and zoom buttons. The key window
 * and the main window can be different ones (as with a panel), so the video window gets main back.
 */
export function makeMainWindow(win: BrowserWindow) {
  const r = runtime();
  if (!r || win.isDestroyed()) return;
  const nsWindow = r.id(koffi.decode(win.getNativeWindowHandle(), 'void *'), r.sel('window'));
  r.send(nsWindow, r.sel('makeMainWindow'));
}

/**
 * How each kind of glass looks, following Apple's advice for media apps:
 * - Buttons and the control bar: clear glass (NSGlassEffectViewStyle 1), which barely blurs the
 *   video, dimmed a little so white icons stay readable over bright scenes.
 * - Panels of text (settings): regular, frosted glass (style 0), so the picture and its subtitles
 *   don't show through sharply behind the text (clear glass would let a subtitle collide with the
 *   rows). Only lightly dimmed: a heavier tint smothers the glass's own brightness, colour and rim,
 *   and the panel reads as a dark box beside the clear control bar.
 */
const LOOK = {
  control: { style: 1, dim: 0.3 },
  panel: { style: 0, dim: 0.2 },
};

/** The glass views behind one window's player controls. */
export class MacGlass {
  private views: Ptr[] = [];
  private looks: (keyof typeof LOOK)[] = [];
  private host: Ptr = null;

  constructor(private win: BrowserWindow) {}

  /** The main page's view: the first web contents view in the window's content view. */
  private hostView(): Ptr {
    const r = runtime();
    if (!r) return null;
    if (this.host) return this.host;
    const root = koffi.decode(this.win.getNativeWindowHandle(), 'void *');
    const content = r.id(r.id(root, r.sel('window')), r.sel('contentView'));
    const subs = r.id(content, r.sel('subviews'));
    const n = Number(r.count(subs, r.sel('count')));
    for (let i = 0; i < n; i++) {
      const v = r.idAt(subs, r.sel('objectAtIndex:'), i);
      if (r.className(v).includes('WebContentsView')) return (this.host = v);
    }
    return null;
  }

  /** Puts glass behind each rect (CSS pixels from the window's top-left) and hides the rest. */
  set(rects: GlassRect[]) {
    const r = runtime();
    const host = rects.length ? this.hostView() : this.host;
    if (!r || !host) return;
    const height = this.win.getContentBounds().height;
    rects.forEach((g, i) => {
      let v = this.views[i];
      if (!v) {
        v = r.initRect(r.id(r.cls('NSGlassEffectView'), r.sel('alloc')), r.sel('initWithFrame:'), { x: 0, y: 0, w: 1, h: 1 });
        r.setObj(host, r.sel('addSubview:'), v);
        this.views[i] = v;
      }
      const look = g.panel ? 'panel' : 'control';
      if (this.looks[i] !== look) {
        const { style, dim } = LOOK[look];
        r.setLong(v, r.sel('setStyle:'), style);
        r.setObj(v, r.sel('setTintColor:'), r.rgba(r.cls('NSColor'), r.sel('colorWithSRGBRed:green:blue:alpha:'), 0, 0, 0, dim));
        this.looks[i] = look;
      }
      // AppKit counts y up from the bottom.
      r.setRect(v, r.sel('setFrame:'), { x: g.x, y: height - g.y - g.h, w: g.w, h: g.h });
      r.setDouble(v, r.sel('setCornerRadius:'), g.r);
      r.setDouble(v, r.sel('setAlphaValue:'), g.a);
      r.setBool(v, r.sel('setHidden:'), false);
    });
    for (let i = rects.length; i < this.views.length; i++) r.setBool(this.views[i], r.sel('setHidden:'), true);
  }

  /** Takes every glass view out of the window. */
  dispose() {
    const r = runtime();
    if (!r) return;
    for (const v of this.views) {
      r.send(v, r.sel('removeFromSuperview'));
      r.send(v, r.sel('release'));
    }
    this.views = [];
    this.looks = [];
    this.host = null;
  }
}
