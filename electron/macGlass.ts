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
//
// koffi runs what it calls on a stack of its own, and V8 stops the app when JavaScript runs there. So nothing
// that makes Electron tell the page or this process something (a window getting the focus, for one) is called
// from here directly: AppKit is asked to do it in a moment, from its own loop (`later`).
import type { BrowserWindow } from 'electron';
import koffi from 'koffi';
import type { GlassLayout, GlassRect } from './types';

type Ptr = unknown;

interface Runtime {
  cls: (name: string) => Ptr;
  sel: (name: string) => Ptr;
  id: (obj: Ptr, sel: Ptr) => Ptr;
  initRect: (obj: Ptr, sel: Ptr, r: Rect) => Ptr;
  setRect: (obj: Ptr, sel: Ptr, r: Rect) => void;
  setDouble: (obj: Ptr, sel: Ptr, v: number) => void;
  setLong: (obj: Ptr, sel: Ptr, v: number) => void;
  setBool: (obj: Ptr, sel: Ptr, v: boolean) => void;
  setObj: (obj: Ptr, sel: Ptr, v: Ptr) => void;
  send: (obj: Ptr, sel: Ptr) => void;
  later: (obj: Ptr, sel: Ptr, what: Ptr, arg: Ptr, wait: boolean) => void;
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
      id: msg('void *', []),
      initRect: msg('void *', [NSRect]),
      setRect: msg('void', [NSRect]),
      setDouble: msg('void', ['double']),
      setLong: msg('void', ['int64']),
      setBool: msg('void', ['bool']),
      setObj: msg('void', ['void *']),
      send: msg('void', []),
      later: msg('void', ['void *', 'void *', 'bool']),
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
  r.later(nsWindow, r.sel('performSelectorOnMainThread:withObject:waitUntilDone:'), r.sel('makeMainWindow'), null, false);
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
  private rects: GlassRect[] = [];
  /** The size of the page when it said where they are. */
  private page = { wide: 0, high: 0 };

  constructor(private win: BrowserWindow) {}

  /**
   * The window's own content view: the glass goes in there, above the page's view. Not in that one: Chromium stretches
   * everything in it over all of it whenever it lays it out (a new size, back from the Dock), and the whole picture
   * lay behind glass until the page next said where its controls are.
   */
  private hostView(): Ptr {
    const r = runtime();
    if (!r || this.host) return this.host;
    const root = koffi.decode(this.win.getNativeWindowHandle(), 'void *');
    return (this.host = r.id(r.id(root, r.sel('window')), r.sel('contentView')));
  }

  /** Puts glass behind each rect (CSS pixels from the window's top-left) and hides the rest. */
  set({ rects, wide, high }: Omit<GlassLayout, 'dpr'>) {
    const r = runtime();
    const host = rects.length ? this.hostView() : this.host;
    if (!r || !host) return;
    this.rects = rects;
    this.page = { wide, high };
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
      r.setDouble(v, r.sel('setCornerRadius:'), g.r);
      r.setDouble(v, r.sel('setAlphaValue:'), g.a);
      r.setBool(v, r.sel('setHidden:'), false);
    });
    for (let i = rects.length; i < this.views.length; i++) r.setBool(this.views[i], r.sel('setHidden:'), true);
    this.place();
  }

  /**
   * Each glass where its control is. Called again at once whenever the window changes size: the page says where its
   * controls are now a frame or two later, but they keep to the edge they belong to, so that's known here already.
   */
  place() {
    const r = runtime();
    if (!r || !this.rects.length || this.win.isDestroyed()) return;
    const now = this.win.getContentBounds();
    const { wide, high } = this.page;
    this.rects.forEach((g, i) => {
      const off = g.x + g.w / 2 - wide / 2;
      const x = g.x + (Math.abs(off) < 2 ? (now.width - wide) / 2 : off < 0 ? 0 : now.width - wide);
      // AppKit counts y up from the bottom.
      const y = (g.panel || g.y + g.h / 2 > high / 2 ? high : now.height) - g.y - g.h;
      r.setRect(this.views[i], r.sel('setFrame:'), { x, y, w: g.w, h: g.h });
    });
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
    this.rects = [];
    this.host = null;
  }
}
