// macOS: the player's controls in their own transparent window over the video, with real Liquid
// Glass between the two (macGlass.ts). The video and its engine stay in the main page
// (src/macPlayer.ts); this window runs the same controls as the Windows overlay window (src/overlay),
// and the main process passes state one way and commands the other:
//
//   main page (engine) --mac-player:state--> here --overlay:state--> controls window
//   controls window --overlay:cmd--> here --mac-player:cmd--> main page (engine)
//
// A window, not a view in the main one: since Electron 35, Chromium draws every web view of a window
// into one layer at the bottom of it, so glass placed in the window covers the controls as well as the
// video (it tints them and bends them at its edges). The glass stays in the main window over the video,
// and this window, a child of the main one, draws the controls above it. It moves with the main
// window and is sized to its content. While the pointer is on the top strip (the window buttons and
// the bar the window drags by), this window lets clicks through to the main one (passThrough). What
// reaches the window's edge (the shade behind the title) is in the main page: macOS rounds this
// window's corners, in full screen too, where the main one's are square.
//
// Used only where AppKit has NSGlassEffectView (macOS 26 and later); elsewhere the controls stay in
// the page with CSS glass.
import { app, BrowserWindow, systemPreferences, type Rectangle, type WebContents } from 'electron';
import { comboOf } from './keys';
import { MacGlass } from './macGlass';
import { nsWindow, objc } from './objc';
import { revive } from './revive';
import type { GlassLayout, OverlayCommand, OverlayState } from './types';

/** How long macOS may take into full screen or out of it. Should it not say that it gave up, the controls are back then. */
const TURN_MS = 3000;
/** The longest the bar waits for the window to take the picture's shape: a slow server takes its time to say what that is. */
const SETTLE_MS = 500;
/** How long the controls' window stays once its page draws nothing: that's surely on it by then. */
const EMPTIED_MS = 100;
/** The longest it waits for that. */
const EMPTY_MS = 1000;

const NO_GLASS: GlassLayout = { dpr: 1, rects: [], wide: 0, high: 0 };

/**
 * AppKit makes the window with the keyboard the main one too, if it can be, and only the main window's close, minimise
 * and zoom buttons have their colour. From here on a window without a minimise button can't, as a panel can't: the
 * controls take the keyboard, and the video's window stays the main one.
 */
export const keepMainWindow = () => objc()?.replace('ElectronNSWindow', 'canBecomeMainWindow', 'NSWindow', 'isMiniaturizable', 'B@:');

/** Gives a window the keyboard, without bringing Marquee to the front. */
const takeKeyboard = (w: BrowserWindow) => objc()?.later(nsWindow(w), 'makeKeyWindow');
const hasKeyboard = (w: BrowserWindow) => !!objc()?.is(nsWindow(w), 'isKeyWindow');

export class MacControls {
  private child: BrowserWindow | null = null;
  private glass: MacGlass;
  private state: OverlayState | null = null;
  /** Where the controls last said their glass is; they only say so when it changes. */
  private layout = NO_GLASS;
  private shown = false;
  /** Between two videos: the window goes once there's nothing on it. */
  private goneTimer?: NodeJS.Timeout;
  private passing = false;
  /** The window is on its way into full screen or out of it. */
  turning = false;
  /** How large it will be there, once that's known. */
  private there: Rectangle | null = null;
  private turnTimer?: NodeJS.Timeout;
  /** A video opens, and the window hasn't its shape yet (settleIn). */
  private settling = false;
  private settleTimer?: NodeJS.Timeout;
  /** The main window is closing or the app quitting, so the controls window may close too. */
  private closing = false;

  constructor(
    private win: BrowserWindow,
    private preload: string,
    private url: string,
  ) {
    this.glass = new MacGlass(win);
    // On its way they have the size they'll need there already.
    const fit = () => this.there || this.fit();
    win.on('resize', fit);
    win.on('move', fit);
    const there = () => this.turn(false);
    win.on('enter-full-screen', there);
    win.on('leave-full-screen', there);
    // Electron only says when it's there. The main window is the only one that goes full screen.
    const listen = (on: boolean, ...names: string[]) => names.map((n) => systemPreferences.subscribeLocalNotification(`NSWindow${n}FullScreenNotification`, () => this.turn(on)));
    const away = [...listen(true, 'WillEnter', 'WillExit'), ...listen(false, 'DidFailToEnter', 'DidFailToExit')];
    win.webContents.on('before-input-event', (e, input) => this.typed(e, input));
    // Back from being hidden, the controls window has the keyboard but nothing in it does.
    app.on('did-become-active', () => this.shown && this.page?.focus());
    win.on('close', () => (this.closing = true));
    app.on('before-quit', () => (this.closing = true));
    win.on('closed', () => {
      for (const id of away) systemPreferences.unsubscribeLocalNotification(id);
      clearTimeout(this.turnTimer);
      clearTimeout(this.settleTimer);
      clearTimeout(this.goneTimer);
      this.glass.dispose();
      if (this.child && !this.child.isDestroyed()) this.child.destroy();
      this.child = null;
    });
  }

  /** The controls window, unless it was never made or is gone (quitting closes it before the page stops). */
  private live() {
    return this.child && !this.child.isDestroyed() ? this.child : null;
  }

  /** The controls' page. */
  get page() {
    return this.live()?.webContents;
  }

  /** Whether an IPC message came from the controls. */
  owns(sender: WebContents) {
    return !!this.live() && sender === this.child!.webContents;
  }

  /** Whether `w` is the controls window, so commands meant for "the window" go to the main one. */
  isControls(w: BrowserWindow | null | undefined) {
    return !!w && w === this.child;
  }

  private create() {
    const child = new BrowserWindow({
      parent: this.win,
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      // The first click works even when Marquee isn't the app in front, as it does in the main window.
      acceptFirstMouse: true,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: this.preload,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        // Its page always draws. Chromium takes it for covered by the main window, which is just as large, whenever that
        // one is brought to the front (a click on the Dock icon), and never looks again: the controls took clicks but
        // stood still. There's nothing to save either: while they're away their page is empty.
        backgroundThrottling: false,
      },
    });
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    child.webContents.on('will-navigate', (e) => e.preventDefault());
    // Close Window (Command-W) with the controls in front closes Marquee's window, as it did before.
    child.on('close', (e) => {
      if (this.closing) return;
      e.preventDefault();
      this.win.close();
    });
    revive(child, () => !this.closing);
    child.loadURL(this.url);
    this.child = child;
    return child;
  }

  private fit() {
    const c = this.live();
    if (!c || !this.shown || this.win.isDestroyed()) return;
    c.setBounds(this.there ?? this.win.getContentBounds());
    this.glass.place();
  }

  /** Whether the controls are to be seen now. */
  private get seen() {
    return this.shown && !this.turning;
  }

  /** Glass where the controls say theirs is, or none while they're away. */
  private showGlass() {
    if (!this.win.isDestroyed()) this.glass.set(this.seen ? this.layout : { ...this.layout, rects: [] });
  }

  /** Shows the controls and their glass, or neither: once anything has changed that `seen` goes by. */
  private look() {
    this.live()?.setOpacity(this.seen ? 1 : 0);
    this.showGlass();
  }

  /**
   * The window goes into full screen or out of it (on), or has got there (off). It takes the picture along
   * (macFullScreen.ts), and the controls would run after it, a step behind. So they're out of the way before that (they
   * have faded by then, if there was time), and come back once they're where they belong.
   */
  private turn(on: boolean) {
    clearTimeout(this.turnTimer);
    if (on) this.turnTimer = setTimeout(() => this.turn(false), TURN_MS);
    if (on === this.turning) return;
    this.turning = on;
    this.there = null;
    if (on) this.page?.send('overlay:turning', 'gone');
    else this.fit();
    this.look();
  }

  /**
   * The window will be there in a moment: the controls take that size once and unseen, not with each of its steps, and
   * only after `first`: the page has the picture to draw then.
   */
  going(to: Rectangle, first?: Promise<unknown>) {
    this.turn(true);
    this.there = to;
    const take = () => this.there === to && this.live()?.setBounds(to);
    if (first) void first.then(take);
    else take();
  }

  /**
   * The player opened or closed in the main page. The window is kept from one video to the next, and macOS shows it with
   * what was on it last. So as a video closes it's out of sight at once, and gone only when its page has drawn nothing.
   */
  setActive(on: boolean) {
    if (on === this.shown || this.win.isDestroyed()) return;
    this.shown = on;
    this.state = null;
    this.layout = NO_GLASS;
    clearTimeout(this.settleTimer);
    clearTimeout(this.goneTimer);
    this.settling = on;
    this.page?.send('overlay:active', on);
    const child = this.live() ?? (on ? this.create() : null);
    this.look();
    // Until it's gone, clicks are the page's under it.
    this.passing = !on;
    child?.setIgnoreMouseEvents(!on);
    if (!on) {
      this.goneTimer = setTimeout(() => this.live()?.hide(), EMPTY_MS);
      this.win.focus();
      this.win.webContents.focus();
    } else if (child) {
      this.settleIn(SETTLE_MS);
      this.fit();
      // The page has the keyboard before the window shows. macOS gives it to the first button of a window nobody in has it,
      // as if by Tab: Close had a ring around it, the controls never went, and Space closed the video.
      child.webContents.focus();
      child.showInactive();
      child.webContents.focus();
    }
  }

  /** The page has nothing on it any more. */
  emptied() {
    if (this.shown) return;
    clearTimeout(this.goneTimer);
    this.goneTimer = setTimeout(() => this.live()?.hide(), EMPTIED_MS);
  }

  /**
   * The pointer is on the top strip (on) or back over the video (off). On the strip, clicks go to the
   * main window, for its buttons and to drag it; the controls still hear the pointer move, to show
   * themselves and to say when it leaves. Off, they take clicks and keys again.
   */
  passThrough(on: boolean) {
    const c = this.live();
    if (!c || !this.shown || on === this.passing) return;
    this.passing = on;
    c.setIgnoreMouseEvents(on, { forward: true });
    if (!on && !hasKeyboard(c)) takeKeyboard(c);
  }

  /**
   * A key pressed in the main window while a video plays: macOS gives that one the keyboard when it's back from the
   * Dock, or after a press on the strip. It's the player's key, and the controls have the keyboard again from there on.
   */
  private typed(e: Electron.Event, input: Electron.Input) {
    const c = this.live();
    if (!c || !this.shown || input.type !== 'keyDown' || input.meta) return;
    const combo = comboOf({ key: input.key, code: input.code, shiftKey: input.shift, ctrlKey: input.control, altKey: input.alt, metaKey: false });
    if (!combo) return;
    e.preventDefault();
    if (!input.isAutoRepeat) c.webContents.send('overlay:key', combo);
    c.webContents.focus();
  }

  /** The window has the picture's shape in `ms`, as near as makes no difference: the bar comes then, not while the edge it stands on still moves. */
  settleIn(ms: number) {
    if (!this.settling) return;
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => {
      this.settling = false;
      if (this.state) this.setState(this.state);
    }, ms);
  }

  setState(s: OverlayState) {
    this.state = s;
    this.live()?.webContents.send('overlay:state', this.getState());
  }

  getState(): OverlayState | null {
    return this.state && { ...this.state, settling: this.settling };
  }

  command(c: OverlayCommand) {
    if (!this.win.isDestroyed()) this.win.webContents.send('mac-player:cmd', c);
  }

  setGlass(layout: GlassLayout) {
    // The controls report CSS pixels from their window's top-left, which is the main window content's.
    this.layout = layout;
    this.showGlass();
  }
}
