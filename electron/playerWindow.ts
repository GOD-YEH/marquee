// The player is mpv's own native window plus a transparent Electron window
// (the overlay) where the controls are drawn. The overlay is made an *owned*
// window of mpv's window, so Windows keeps it directly above the video, hides
// it when mpv is minimized, and it never shows in the taskbar. Its bounds
// follow mpv's client area.
//
// (Embedding mpv inside an Electron window was tried first, but Chromium's own
// drawing surface sometimes ends up above mpv's and the video goes black.)
import { BrowserWindow, screen } from 'electron';
import type { OverlayState } from './types';
import { clientRect, findWindowByPid, handleOf, isWindow, setOwner } from './win32';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class PlayerWindows {
  overlay?: BrowserWindow;
  private mpvHwnd = 0;
  private syncTimer?: NodeJS.Timeout;
  private lastBounds = '';

  constructor(private preload: string, private loadRenderer: (w: BrowserWindow, hash: string) => void) {}

  get isOpen() {
    return !!this.overlay && !this.overlay.isDestroyed();
  }

  /** Waits for mpv's window to appear, then creates the overlay above it. */
  async attach(mpvPid: number) {
    this.close();
    for (let i = 0; i < 100 && !this.mpvHwnd; i++) {
      this.mpvHwnd = findWindowByPid('mpv', mpvPid);
      if (!this.mpvHwnd) await sleep(50);
    }
    if (!this.mpvHwnd) throw new Error("mpv's window did not appear");

    const b = this.bounds() || { x: 100, y: 100, width: 1280, height: 720 };
    const overlay = new BrowserWindow({
      ...b,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      show: false,
      webPreferences: { preload: this.preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    this.overlay = overlay;
    setOwner(handleOf(overlay.getNativeWindowHandle()), this.mpvHwnd);
    this.loadRenderer(overlay, 'overlay');
    overlay.once('ready-to-show', () => {
      this.sync();
      overlay.show();
      overlay.focus();
    });
    overlay.on('closed', () => {
      if (this.overlay === overlay) this.overlay = undefined;
    });

    // Follow mpv's window (move / resize / fullscreen). Cheap: one Win32 call per tick.
    this.syncTimer = setInterval(() => this.sync(), 16);
  }

  /** mpv's client area in DIPs (Electron's coordinate space). */
  private bounds() {
    const r = clientRect(this.mpvHwnd);
    if (!r || r.width < 2 || r.height < 2) return null;
    const d = screen.screenToDipRect(null, r);
    return { x: Math.round(d.x), y: Math.round(d.y), width: Math.round(d.width), height: Math.round(d.height) };
  }

  private sync() {
    const o = this.overlay;
    if (!o || o.isDestroyed()) return;
    if (!isWindow(this.mpvHwnd)) return this.close();
    const b = this.bounds();
    if (!b) return; // minimized: the owned overlay is hidden by Windows
    const key = `${b.x},${b.y},${b.width},${b.height}`;
    if (key !== this.lastBounds) {
      this.lastBounds = key;
      o.setBounds(b);
    }
  }

  /** Give keyboard focus back to the controls (e.g. after mpv's window was activated). */
  focus() {
    if (this.isOpen && !this.overlay!.isFocused()) this.overlay!.focus();
  }

  send(channel: 'overlay:state' | 'overlay:key', payload: OverlayState | string) {
    if (this.isOpen) this.overlay!.webContents.send(channel, payload);
  }

  close() {
    clearInterval(this.syncTimer);
    this.syncTimer = undefined;
    this.lastBounds = '';
    this.mpvHwnd = 0;
    if (this.isOpen) this.overlay!.destroy();
    this.overlay = undefined;
  }
}
