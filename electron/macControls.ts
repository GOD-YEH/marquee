// macOS: the player's controls in their own transparent web view over the video, with real Liquid
// Glass between the two (macGlass.ts). The video and its engine stay in the main page
// (src/macPlayer.ts); this view runs the same controls as the Windows overlay window (src/overlay),
// and the main process passes state one way and commands the other:
//
//   main page (engine) --mac-player:state--> here --overlay:state--> controls view
//   controls view --overlay:cmd--> here --mac-player:cmd--> main page (engine)
//
// Used only where AppKit has NSGlassEffectView (macOS 26 and later); elsewhere the controls stay in
// the page with CSS glass.
import { WebContentsView, type BrowserWindow, type WebContents } from 'electron';
import { MacGlass } from './macGlass';
import type { GlassLayout, OverlayCommand, OverlayState } from './types';

export class MacControls {
  private view: WebContentsView | null = null;
  private glass: MacGlass;
  private state: OverlayState | null = null;
  private shown = false;

  constructor(
    private win: BrowserWindow,
    private preload: string,
    private url: string,
  ) {
    this.glass = new MacGlass(win);
    const fit = () => this.fit();
    win.on('resize', fit);
    win.on('enter-full-screen', fit);
    win.on('leave-full-screen', fit);
    win.on('closed', () => this.glass.dispose());
  }

  /** Whether an IPC message came from the controls view. */
  owns(sender: WebContents) {
    return !!this.view && sender === this.view.webContents;
  }

  private create() {
    const view = new WebContentsView({
      webPreferences: { preload: this.preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    view.setBackgroundColor('#00000000');
    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    view.webContents.on('will-navigate', (e) => e.preventDefault());
    view.webContents.loadURL(this.url);
    this.win.contentView.addChildView(view);
    this.view = view;
  }

  private fit() {
    if (!this.view) return;
    const { width, height } = this.win.getContentBounds();
    this.view.setBounds({ x: 0, y: 0, width, height });
  }

  /** The player opened or closed in the main page. */
  setActive(on: boolean) {
    if (on === this.shown) return;
    this.shown = on;
    if (on) {
      if (!this.view) this.create();
      this.fit();
      this.view!.setVisible(true);
      this.view!.webContents.focus();
    } else {
      this.view?.setVisible(false);
      this.glass.set([]);
      this.win.webContents.focus();
    }
  }

  setState(s: OverlayState) {
    this.state = s;
    this.view?.webContents.send('overlay:state', s);
  }

  getState() {
    return this.state;
  }

  command(c: OverlayCommand) {
    this.win.webContents.send('mac-player:cmd', c);
  }

  setGlass(layout: GlassLayout) {
    // The controls report CSS pixels from the view's top-left, which is the window content's.
    this.glass.set(this.shown ? layout.rects : []);
  }
}
