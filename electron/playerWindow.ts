// The player is mpv's own native window plus a transparent Electron window
// (the overlay) where the controls are drawn. The overlay is made an *owned*
// window of mpv's window, so Windows keeps it directly above the video, hides
// it when mpv is minimized, and it never shows in the taskbar. Its bounds
// follow mpv's client area.
//
// mpv's window has no title bar (mpv.conf), so to the person it's one window
// with the picture up to its edge. What a title bar is for is among the controls
// (src/overlay/WindowFrame.tsx): moving, sizing, minimizing and the rest are
// asked for there and done to mpv's window here.
//
// (Embedding mpv inside an Electron window was tried first, but Chromium's own
// drawing surface sometimes ends up above mpv's and the video goes black.)
import { BrowserWindow, Menu, screen, type MenuItemConstructorOptions } from 'electron';
import { revive } from './revive';
import type { OverlayCommand, OverlayState } from './types';
import { dressWindow, findWindowByPid, grab, handleOf, hideWindow, idleInFront, isVisible, isWindow, letsThrough, onMoved, placeOf, setOwner, showInUse, systemCommand, toFront } from './win32';

/** What the controls have to know about the window they're over, and about their own. */
type Stand = Pick<OverlayState, 'window' | 'veil'>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** How long mpv's window may take to appear, on a slow computer. */
const WINDOW_MS = 30_000;
/** How long the program for the controls' page may take to start, before mpv is started anyway. */
const PAGE_MS = 2_000;
/** How often to look at it, while Windows says when it moves and if it doesn't. */
const LOOK_MS = 50;
const FRAME_MS = 16;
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
  private stopFollowing?: () => void;
  private lastBounds = '';
  private lastStand = '';
  /** How many looks in a row mpv's window has had the keyboard for nothing. */
  private idle = 0;
  private stands?: (how: Stand) => void;
  /** Keys pressed in mpv's window while the controls are still loading, until they can take them. */
  private early?: string[];
  /** The controls have been drawn and take keys, so they can be shown. */
  private ready?: Promise<unknown>;
  private heard?: () => void;

  constructor(private preload: string, private appId: string, private loadRenderer: (w: BrowserWindow, hash: string) => void) {}

  get isOpen() {
    return !!this.overlay && !this.overlay.isDestroyed();
  }

  /**
   * Loads the overlay, out of sight. It takes about as long as mpv does to start, so they start together, nearly:
   * this resolves once the page's program is there. Windows hands a new program every line that's just being laid to
   * another one, and with the page's in mpv's hands too we'd never hear that the page has crashed.
   */
  async prepare(fullscreen: boolean) {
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
    revive(overlay);
    overlay.on('closed', () => {
      if (this.overlay !== overlay) return;
      this.overlay = undefined;
      // Alt+F4, which the controls get because they have the keyboard. It means the player.
      if (isWindow(this.mpvHwnd)) systemCommand(this.mpvHwnd, 'close');
    });
    const there = () => overlay.isDestroyed() || overlay.webContents.getOSProcessId();
    for (const end = Date.now() + PAGE_MS; !there() && Date.now() < end; ) await sleep(2);
  }

  /**
   * Waits for mpv's window to appear and puts the overlay above it. Gives up once it isn't `wanted` any more.
   * `stands` is told how the two stand, now and whenever that changes.
   */
  async attach(mpvPid: number, wanted: () => boolean, stands: (how: Stand) => void) {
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
    // The keyboard is with the controls, but the frame is mpv's.
    overlay.on('focus', () => showInUse(hwnd, true));
    overlay.on('blur', () => showInUse(hwnd, false));
    // mpv makes its window tiny and out of sight. It has its size and place once it shows it.
    await once(() => isVisible(hwnd));
    // Follow mpv's window (move / resize / fullscreen) in the same frame, so the two move as one. And look now and
    // then as well, for what Windows says nothing about. That's cheap: a few Win32 calls.
    this.stands = stands;
    this.sync();
    try {
      this.stopFollowing = onMoved(hwnd, () => isWindow(hwnd) && this.sync());
    } catch (e) {
      console.error('Windows won’t say when the player’s window moves:', e);
    }
    this.syncTimer = setInterval(() => this.look(), this.stopFollowing ? LOOK_MS : FRAME_MS);
    void this.ready!
      .then(() => Promise.race([repainted(overlay), sleep(250)]))
      .then(() => {
        if (this.overlay !== overlay || this.mpvHwnd !== hwnd) return;
        overlay.show();
        overlay.focus();
      });
  }

  private look() {
    this.sync();
    // The keyboard is for the controls. mpv's window gets it when it's picked on the taskbar or has been moved.
    this.idle = this.mpvHwnd && idleInFront(this.mpvHwnd) ? this.idle + 1 : 0;
    if (this.idle > 1 && this.overlay?.isVisible()) this.overlay.focus();
  }

  private sync() {
    const o = this.overlay;
    if (!o || o.isDestroyed()) return;
    if (!isWindow(this.mpvHwnd)) return this.close();
    const place = placeOf(this.mpvHwnd);
    if (!place || place.width < 2 || place.height < 2) return; // minimized: the owned overlay is hidden by Windows
    const { maximized, edged, titled, arranged, ...client } = place;
    // mpv's client area in DIPs (Electron's coordinate space).
    const d = screen.screenToDipRect(null, client);
    const b = { x: Math.round(d.x), y: Math.round(d.y), width: Math.round(d.width), height: Math.round(d.height) };
    const key = `${b.x},${b.y},${b.width},${b.height}`;
    if (key !== this.lastBounds) {
      this.lastBounds = key;
      o.setBounds(b);
    }
    const veil = letsThrough(handleOf(o.getNativeWindowHandle()));
    const stand = `${maximized},${edged},${titled},${arranged},${veil}`;
    if (stand !== this.lastStand) {
      this.lastStand = stand;
      this.stands?.({ window: titled ? undefined : { maximized, edged, round: edged && !maximized && !arranged }, veil });
    }
  }

  /** What's asked of the window by the controls, which have the place of its title bar. */
  act(c: Extract<OverlayCommand, { type: 'window' | 'grab' }>) {
    const hwnd = this.mpvHwnd;
    if (!isWindow(hwnd)) return;
    const maximized = !!placeOf(hwnd)?.maximized;
    if (c.type === 'grab') grab(hwnd, c.by);
    else if (c.to === 'menu') this.menu(maximized, c.byKey ? { x: 0, y: 0 } : {});
    else if (c.to === 'front') toFront(hwnd);
    else if (c.to === 'minimize') systemCommand(hwnd, 'minimize');
    else if (c.to === 'maximize') systemCommand(hwnd, maximized ? 'restore' : 'maximize');
  }

  /** The menu a title bar has, where the mouse is or at a place of the window. mpv's own is light, and has all of mpv in it. */
  private menu(maximized: boolean, at: { x?: number; y?: number }) {
    const item = (label: string, what: Parameters<typeof systemCommand>[1], enabled = true): MenuItemConstructorOptions => ({ label, enabled, click: () => systemCommand(this.mpvHwnd, what) });
    Menu.buildFromTemplate([
      item('Restore', 'restore', maximized),
      item('Minimize', 'minimize'),
      item('Maximize', 'maximize', !maximized),
      { type: 'separator' },
      { ...item('Close', 'close'), accelerator: 'Alt+F4', registerAccelerator: false },
    ]).popup({ window: this.overlay, ...at });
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
    this.stopFollowing?.();
    this.syncTimer = this.stopFollowing = this.stands = undefined;
    this.lastBounds = this.lastStand = '';
    this.idle = 0;
    if (isWindow(this.mpvHwnd)) hideWindow(this.mpvHwnd);
    this.mpvHwnd = 0;
    const { overlay } = this;
    this.overlay = this.early = this.ready = this.heard = undefined;
    if (overlay && !overlay.isDestroyed()) overlay.destroy();
  }
}
