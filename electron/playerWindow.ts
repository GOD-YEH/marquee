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
import { clientRect, dressWindow, findWindowByPid, handleOf, hideWindow, isVisible, isWindow, setOwner, showInUse } from './win32';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** How long mpv's window may take to appear, on a slow computer. */
const WINDOW_MS = 30_000;
/** The size mpv's window opens in, near enough: three quarters of the screen (`--autofit` in playback.ts) or all of it. */
function likelySize(fullscreen: boolean) {
  const { bounds, workArea } = screen.getPrimaryDisplay();
  if (fullscreen) return { width: bounds.width, height: bounds.height };
  const height = Math.min(workArea.height * 0.75, (workArea.width * 0.75 * 9) / 16);
  return { width: Math.round((height * 16) / 9), height: Math.round(height) };
}

/** Once the page has been drawn in the size its window has now. */
const repainted = (w: BrowserWindow) =>
  w.webContents.executeJavaScript('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))').catch(() => undefined);

export class PlayerWindows {
  overlay?: BrowserWindow;
  private mpvHwnd = 0;
  private syncTimer?: NodeJS.Timeout;
  private lastBounds = '';
  /** Keys pressed in mpv's window while the controls are still loading, until they can take them. */
  private early?: string[];
  /** The controls have been drawn and take keys, so they can be shown. */
  private ready?: Promise<unknown>;
  private heard?: () => void;

  constructor(private preload: string, private appId: string, private loadRenderer: (w: BrowserWindow, hash: string) => void) {}

  get isOpen() {
    return !!this.overlay && !this.overlay.isDestroyed();
  }

  /** Loads the overlay, out of sight. It takes about as long as mpv does to start, so they start together. */
  prepare(fullscreen: boolean) {
    this.close();
    const overlay = new BrowserWindow({
      ...likelySize(fullscreen),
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
    this.early = [];
    this.ready = Promise.all([new Promise<void>((done) => overlay.once('ready-to-show', () => done())), new Promise<void>((done) => (this.heard = done))]);
    this.loadRenderer(overlay, 'overlay');
    overlay.on('closed', () => {
      if (this.overlay === overlay) this.overlay = undefined;
    });
  }

  /** Waits for mpv's window to appear and puts the overlay above it. Gives up once it isn't `wanted` any more. */
  async attach(mpvPid: number, wanted: () => boolean) {
    const overlay = this.overlay!;
    const end = Date.now() + WINDOW_MS;
    const once = async <T>(test: () => T) => {
      for (; ; await sleep(10)) {
        if (!wanted() || overlay.isDestroyed()) throw new Error('The video player closed while it was starting.');
        const found = test();
        if (found) return found;
        if (Date.now() > end) throw new Error('The video player’s window didn’t open.');
      }
    };
    const hwnd = await once(() => findWindowByPid('mpv', mpvPid));
    this.mpvHwnd = hwnd;
    dressWindow(hwnd, process.execPath, this.appId);
    setOwner(handleOf(overlay.getNativeWindowHandle()), hwnd);
    // The keyboard is with the controls, but the title bar is on mpv's window.
    overlay.on('focus', () => showInUse(hwnd, true));
    overlay.on('blur', () => showInUse(hwnd, false));
    // mpv makes its window tiny and out of sight. It has its size and place once it shows it.
    await once(() => isVisible(hwnd));
    // Follow mpv's window (move / resize / fullscreen). Cheap: one Win32 call per tick.
    this.sync();
    this.syncTimer = setInterval(() => this.sync(), 16);
    void this.ready!
      .then(() => Promise.race([repainted(overlay), sleep(250)]))
      .then(() => {
        if (this.overlay !== overlay || this.mpvHwnd !== hwnd) return;
        overlay.show();
        overlay.focus();
      });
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
    if (channel === 'overlay:key' && this.early) this.early.push(payload as string);
    else if (this.isOpen) this.overlay!.webContents.send(channel, payload);
  }

  /** The controls have loaded and are listening: they get what was pressed before. */
  listening() {
    const keys = this.early ?? [];
    this.early = undefined;
    this.heard?.();
    for (const k of keys) this.send('overlay:key', k);
  }

  /** Takes the player off the screen. mpv's window goes with it, which mpv itself may take a while over. */
  close() {
    clearInterval(this.syncTimer);
    this.syncTimer = undefined;
    this.lastBounds = '';
    if (isWindow(this.mpvHwnd)) hideWindow(this.mpvHwnd);
    this.mpvHwnd = 0;
    if (this.isOpen) this.overlay!.destroy();
    this.overlay = this.early = this.ready = this.heard = undefined;
  }
}
