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
import { app, BrowserWindow, systemPreferences, type WebContents } from 'electron';
import { MacGlass, makeMainWindow } from './macGlass';
import type { GlassLayout, GlassRect, OverlayCommand, OverlayState } from './types';

/** How long macOS may take into full screen or out of it. It doesn't say when it gave up. */
const TURN_MS = 3000;

export class MacControls {
  private child: BrowserWindow | null = null;
  private glass: MacGlass;
  private state: OverlayState | null = null;
  /** Where the controls last said their glass is; they only say so when it changes. */
  private rects: GlassRect[] = [];
  private shown = false;
  private passing = false;
  /** The window is on its way into full screen or out of it. */
  private turning = false;
  private turnTimer?: NodeJS.Timeout;
  /** The main window is closing or the app quitting, so the controls window may close too. */
  private closing = false;

  constructor(
    private win: BrowserWindow,
    private preload: string,
    private url: string,
  ) {
    this.glass = new MacGlass(win);
    const fit = () => this.fit();
    win.on('resize', fit);
    win.on('move', fit);
    const there = () => this.turn(false);
    win.on('enter-full-screen', there);
    win.on('leave-full-screen', there);
    // Electron only says when it's there. The main window is the only one that goes full screen.
    const away = ['NSWindowWillEnterFullScreenNotification', 'NSWindowWillExitFullScreenNotification'].map((n) => systemPreferences.subscribeLocalNotification(n, () => this.turn(true)));
    win.on('close', () => (this.closing = true));
    app.on('before-quit', () => (this.closing = true));
    win.on('closed', () => {
      for (const id of away) systemPreferences.unsubscribeLocalNotification(id);
      clearTimeout(this.turnTimer);
      this.glass.dispose();
      if (this.child && !this.child.isDestroyed()) this.child.destroy();
      this.child = null;
    });
  }

  /** The controls window, unless it was never made or is gone (quitting closes it before the page stops). */
  private live() {
    return this.child && !this.child.isDestroyed() ? this.child : null;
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
      webPreferences: { preload: this.preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    child.webContents.on('will-navigate', (e) => e.preventDefault());
    // Close Window (Command-W) with the controls in front closes Marquee's window, as it did before.
    child.on('close', (e) => {
      if (this.closing) return;
      e.preventDefault();
      this.win.close();
    });
    // It takes clicks and keys, but the video window stays the main one, so its close, minimise and
    // zoom buttons keep their colour (Electron's focus event means "became the main window").
    child.on('focus', () => makeMainWindow(this.win));
    // The controls stopped (a crash): open them again, or the video would have none.
    child.webContents.on('render-process-gone', (_e, details) => {
      if (details.reason !== 'clean-exit' && !child.isDestroyed() && !this.closing) child.webContents.reload();
    });
    child.loadURL(this.url);
    this.child = child;
    return child;
  }

  private fit() {
    const c = this.live();
    if (c && !this.win.isDestroyed()) c.setBounds(this.win.getContentBounds());
  }

  /**
   * The window goes into full screen or out of it (on), or has got there (off). macOS gives it its new size at once,
   * then moves a picture of it, without this window: the controls would jump to their new places over the old
   * picture, and be gone, and be back. So they're out of the way before that (the controls fade themselves when it was
   * their button; the green one gives no warning), and come back once they're where they belong.
   */
  private turn(on: boolean) {
    clearTimeout(this.turnTimer);
    if (on) this.turnTimer = setTimeout(() => this.turn(false), TURN_MS);
    if (on === this.turning) return;
    this.turning = on;
    const c = this.live();
    if (on) {
      c?.webContents.send('overlay:turning');
      c?.setOpacity(0);
      this.glass.set([]);
    } else {
      this.fit();
      c?.setOpacity(1);
      this.glass.set(this.shown ? this.rects : []);
    }
  }

  /** The player opened or closed in the main page. */
  setActive(on: boolean) {
    if (on === this.shown || this.win.isDestroyed()) return;
    this.shown = on;
    if (on) {
      this.live()?.webContents.send('overlay:opened');
      const child = this.live() ?? this.create();
      this.fit();
      this.passThrough(false);
      child.setOpacity(this.turning ? 0 : 1);
      // The page has the keyboard before the window shows. macOS gives it to the first button of a window nobody in has it,
      // as if by Tab: Close had a ring around it, the controls never went, and Space closed the video.
      child.webContents.focus();
      child.show();
      child.webContents.focus();
      this.glass.set(this.turning ? [] : this.rects);
    } else {
      this.passThrough(false);
      this.live()?.hide();
      this.glass.set([]);
      this.win.focus();
      this.win.webContents.focus();
    }
  }

  /**
   * The pointer is on the top strip (on) or back over the video (off). On the strip, clicks go to the
   * main window, for its buttons and to drag it; the controls still hear the pointer move, to show
   * themselves and to say when it leaves. Off, they take clicks and keys again.
   */
  passThrough(on: boolean) {
    const c = this.live();
    if (!c || on === this.passing) return;
    this.passing = on;
    c.setIgnoreMouseEvents(on, { forward: true });
    if (!on && this.shown && !c.isFocused()) c.focus();
  }

  setState(s: OverlayState) {
    this.state = s;
    this.live()?.webContents.send('overlay:state', s);
  }

  getState() {
    return this.state;
  }

  command(c: OverlayCommand) {
    if (!this.win.isDestroyed()) this.win.webContents.send('mac-player:cmd', c);
  }

  setGlass(layout: GlassLayout) {
    // The controls report CSS pixels from their window's top-left, which is the main window content's.
    this.rects = layout.rects;
    if (!this.win.isDestroyed()) this.glass.set(this.shown && !this.turning ? this.rects : []);
  }
}
