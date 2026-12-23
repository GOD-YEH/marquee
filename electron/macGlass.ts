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
// AppKit is reached through objc.ts.
import type { BrowserWindow } from 'electron';
import { nsWindow, objc, type Ptr } from './objc';
import type { GlassLayout, GlassRect } from './types';

let available: boolean | undefined;
/** Whether this system has the glass (macOS 26 and later). */
export const glassAvailable = () => (available ??= !!objc()?.cls('NSGlassEffectView'));

/**
 * Makes `win` the main window again, leaving the keyboard where it is. While a video plays, the
 * player's controls window (macControls.ts) takes the keyboard, and AppKit makes the key window the
 * main one too, which greys out the video window's close, minimise and zoom buttons. The key window
 * and the main window can be different ones (as with a panel), so the video window gets main back.
 */
export function makeMainWindow(win: BrowserWindow) {
  if (!win.isDestroyed()) objc()?.later(nsWindow(win), 'makeMainWindow');
}

/** The same with `child` taking the keyboard, in one go: the buttons would turn grey for a moment. */
export function takeKeyboard(child: BrowserWindow, win: BrowserWindow) {
  if (!child.isDestroyed() && !win.isDestroyed()) objc()?.together([nsWindow(child), 'makeKeyWindow'], [nsWindow(win), 'makeMainWindow']);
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
    const r = objc();
    if (!r || this.host) return this.host;
    return (this.host = r.id(nsWindow(this.win), r.sel('contentView')));
  }

  /** Puts glass behind each rect (CSS pixels from the window's top-left) and hides the rest. */
  set({ rects, wide, high }: Omit<GlassLayout, 'dpr'>) {
    const r = objc();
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
    const r = objc();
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
    const r = objc();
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
