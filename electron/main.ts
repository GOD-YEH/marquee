import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, safeStorage, screen, session as electronSession, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import crypto from 'node:crypto';
import { Downloads, MEDIA_SCHEME } from './downloads';
import { Playback, THUMBS_SCHEME } from './playback';
import { PlayerWindows } from './playerWindow';
import { Updater } from './updater';
import { PICTURE_MODES, type GlassLayout, type OverlayCommand, type OverlayState, type PlayRequest, type PlayerEvent, type PictureMode, type Session, type Settings, type WindowState } from './types';
import { withChoice, type AudioChoice, type SubChoice } from './tracks';
import { mpvInputConf } from './keys';
import { MacControls } from './macControls';
import { glassAvailable } from './macGlass';

// Dev/testing: use a separate profile (settings, saved sign-in) when set, so tests never touch the real one.
if (process.env.MARQUEE_USER_DATA) app.setPath('userData', process.env.MARQUEE_USER_DATA);

// One Marquee per profile: launching it again brings the open window forward instead.
const isFirstInstance = app.requestSingleInstanceLock();
if (!isFirstInstance) app.quit();

// The built app is served from its own scheme rather than file://, because fetch() and module
// workers don't work on file:// pages, and the subtitle renderer (libass in WebAssembly) needs both.
const APP_SCHEME = 'marquee-app';
const APP_URL = `${APP_SCHEME}://app/index.html`;
const DIST = path.join(__dirname, '..', 'dist');

// Scrubbing thumbnails reach the overlay through a private scheme (see Playback.thumbnailSheet).
protocol.registerSchemesAsPrivileged([
  { scheme: THUMBS_SCHEME, privileges: { standard: true, secure: true } },
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  // Downloaded videos, subtitles and artwork (Downloads.serve). Streamed with ranges for seeking, and
  // readable across schemes so the in-page player's upscaling can read the video's frames.
  { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } },
]);

/** Serves a file from dist/ for marquee-app://app/<path>, and nothing outside it. */
function serveApp(req: Request) {
  const file = path.normalize(path.join(DIST, decodeURIComponent(new URL(req.url).pathname)));
  if (!file.startsWith(DIST + path.sep)) return new Response('Not found', { status: 404 });
  return net.fetch(pathToFileURL(file).toString());
}

let win: BrowserWindow | null = null;
let macControls: MacControls | null = null;

// ---------- Persistent storage ----------

const dataDir = () => app.getPath('userData');
const settingsFile = () => path.join(dataDir(), 'settings.json');
const sessionFile = () => path.join(dataDir(), 'session.bin');

function loadSettings(): Settings {
  let s: Partial<Settings> = {};
  try {
    s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
  } catch {
    /* first run */
  }
  const full: Settings = {
    deviceId: s.deviceId || crypto.randomUUID(),
    // Windows' mpv player opens fullscreen by default; the Mac app opens videos in the window,
    // fitted to the picture, as Mac players do.
    fullscreen: s.fullscreen ?? process.platform !== 'darwin',
    mpvPath: s.mpvPath,
    playerPrefs: s.playerPrefs,
    trackMemory: s.trackMemory,
    window: s.window,
    playerKeys: s.playerKeys,
    upscaling: s.upscaling,
    pictureMode: PICTURE_MODES.includes(s.pictureMode as PictureMode) ? s.pictureMode : undefined,
    downloadFolder: typeof s.downloadFolder === 'string' && s.downloadFolder ? s.downloadFolder : undefined,
  };
  if (!s.deviceId) saveSettings(full);
  return full;
}

function saveSettings(s: Settings) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2));
}

/** Saves a show's audio and/or subtitle choice. */
function rememberTracks(seriesId: string, patch: { audio?: AudioChoice; sub?: SubChoice }) {
  const s = loadSettings();
  saveSettings({ ...s, trackMemory: withChoice(s.trackMemory, seriesId, patch) });
}

/** The signed-in account, read from disk once at start (loadSession) and kept as it changes (downloads ask often). */
let sessionCache: Session | null = null;
function currentSession(): Session | null {
  return sessionCache;
}

/** Reads the saved sign-in, encrypted with the system keychain where there is one. Called once, before the window opens. */
async function loadSession() {
  let raw: Buffer;
  try {
    raw = await fs.promises.readFile(sessionFile());
  } catch {
    return;
  }
  try {
    if (await safeStorage.isAsyncEncryptionAvailable()) {
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(raw);
      sessionCache = JSON.parse(result);
      // The keychain's key changed; store the sign-in again under the new one.
      if (shouldReEncrypt) saveSession(sessionCache);
      return;
    }
  } catch {
    // Saved before encryption was available here; read it as it is below.
  }
  try {
    sessionCache = JSON.parse(raw.toString('utf8'));
  } catch {
    sessionCache = null;
  }
}

/** Writes go one after another, so a quick sign-out and sign-in can't land out of order. */
let sessionWrites: Promise<void> = Promise.resolve();
function saveSession(s: Session | null) {
  sessionCache = s;
  sessionWrites = sessionWrites
    .then(async () => {
      if (!s) return fs.promises.rm(sessionFile(), { force: true });
      const json = JSON.stringify(s);
      const data = (await safeStorage.isAsyncEncryptionAvailable()) ? await safeStorage.encryptStringAsync(json) : Buffer.from(json, 'utf8');
      await fs.promises.mkdir(dataDir(), { recursive: true });
      await fs.promises.writeFile(sessionFile(), data);
    })
    .catch((e) => console.error('Saving the sign-in failed:', e));
}

// ---------- mpv location ----------

function bundledMpvDir() {
  return app.isPackaged ? path.join(process.resourcesPath, 'mpv') : path.join(app.getAppPath(), 'resources', 'mpv');
}

function findOnPath(exe: string) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    const p = path.join(dir, exe);
    if (dir && fs.existsSync(p)) return p;
  }
  return undefined;
}

function resolveMpv(): string {
  // The controls window is glued to mpv's window through Windows APIs (win32.ts), and the
  // bundled mpv is a Windows program; elsewhere, starting it fails with an unreadable error.
  if (process.platform !== 'win32') throw new Error('Playing video in the desktop app works on Windows only, for now.');
  const s = loadSettings();
  if (s.mpvPath && fs.existsSync(s.mpvPath)) return s.mpvPath;
  const bundled = path.join(bundledMpvDir(), 'mpv.exe');
  if (fs.existsSync(bundled)) return bundled;
  const onPath = findOnPath('mpv.exe');
  if (onPath) return onPath;
  throw new Error('mpv was not found. Run "npm run fetch-mpv", install mpv, or set its path in Settings.');
}

// ---------- Playback ----------

function showMainWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

const emit = (e: PlayerEvent) => {
  if (!win) return;
  win.webContents.send('player:event', e);
  if (e.type === 'ended' || e.type === 'error') showMainWindow();
};

/** Loads the renderer (dev server or built files) into a window, at a given #hash route. */
function loadRenderer(w: BrowserWindow, hash = '') {
  // A window only ever shows the app. A link or file dropped on it would otherwise replace the app
  // with that page, and the page would get the preload's API (the saved sign-in included).
  const page = (url: string) => url.split('#')[0];
  w.webContents.on('will-navigate', (e, url) => {
    if (page(url) !== page(w.webContents.getURL())) e.preventDefault();
  });
  const devUrl = process.env.VITE_DEV_URL;
  if (devUrl) w.loadURL(hash ? `${devUrl}#${hash}` : devUrl);
  else w.loadURL(hash ? `${APP_URL}#${hash}` : APP_URL);
}

const playerWindows = new PlayerWindows(path.join(__dirname, 'preload.js'), loadRenderer);

// ---------- Downloads ----------

/** Where new downloads go: the folder chosen in Settings, else Marquee in Videos (Movies on a Mac). */
const downloadFolder = () => loadSettings().downloadFolder || path.join(app.getPath('videos'), 'Marquee');

/** The sign-in header for the main process's own requests (the only form Jellyfin 12 accepts, with ApiKey). */
const authHeader = (s: Session) =>
  `MediaBrowser Client="Marquee", Device="${process.platform === 'darwin' ? 'Mac' : 'Windows'}", DeviceId="${loadSettings().deviceId}", ` +
  `Version="${app.getVersion()}", Token="${s.token}"`;

/** Whether an address is on the signed-in server (which may sit under a path, as https://host/jellyfin). */
function onServer(url: string, server: string) {
  const base = server.replace(/\/+$/, '');
  return url.startsWith(base + '/') || url === base;
}

/**
 * The page's requests to the signed-in server that it can't add headers to itself (the video, scrub
 * thumbnails, subtitle fonts) get the sign-in header here, so the token never rides in an address.
 * Requests that already carry one (the page's API calls) are left alone.
 */
function signServerRequests() {
  electronSession.defaultSession.webRequest.onBeforeSendHeaders((details, done) => {
    const s = currentSession();
    const headers = details.requestHeaders;
    if (s && onServer(details.url, s.server) && !Object.keys(headers).some((k) => k.toLowerCase() === 'authorization'))
      headers.Authorization = authHeader(s);
    done({ requestHeaders: headers });
  });
}

const downloads = new Downloads({
  file: path.join(dataDir(), 'downloads.json'),
  folder: downloadFolder,
  session: currentSession,
  authHeader,
  // The Mac app's in-page player can't read subtitles from inside the file; mpv can.
  saveEmbeddedSubtitles: process.platform === 'darwin',
  emit: (info) => {
    if (win && !win.isDestroyed()) win.webContents.send('downloads:changed', info);
  },
});

const playback = new Playback({
  version: app.getVersion(),
  mpvExe: resolveMpv,
  configDir: () => {
    const dir = bundledMpvDir();
    return fs.existsSync(path.join(dir, 'mpv.conf')) ? dir : undefined;
  },
  inputConf: () => {
    try {
      const file = path.join(dataDir(), 'input.conf');
      fs.mkdirSync(dataDir(), { recursive: true });
      fs.writeFileSync(file, mpvInputConf(loadSettings().playerKeys));
      return file;
    } catch {
      return undefined; // mpv falls back to the bundled input.conf
    }
  },
  deviceId: () => loadSettings().deviceId,
  fullscreen: () => loadSettings().fullscreen,
  skipPrefs: () => loadSettings().skip ?? {},
  prefs: () => loadSettings().playerPrefs || {},
  savePref: (prop, value) => {
    const s = loadSettings();
    const prefs: Record<string, unknown> = { ...(s.playerPrefs || {}) };
    if (value === undefined) delete prefs[prop];
    else prefs[prop] = value;
    saveSettings({ ...s, playerPrefs: prefs });
  },
  trackMemory: (seriesId) => loadSettings().trackMemory?.[seriesId],
  rememberTracks,
  pictureMode: () => loadSettings().pictureMode ?? 'standard',
  savePictureMode: (mode) => saveSettings({ ...loadSettings(), pictureMode: mode }),
  windows: playerWindows,
  emit,
  local: (itemId) => downloads.local(itemId),
  savePosition: (itemId, ticks, synced) => downloads.savePosition(itemId, ticks, synced),
  nextDownloaded: (item) => downloads.nextEpisode(item),
});

// ---------- Menu ----------

/**
 * Electron's default menu ships reload and developer-tools shortcuts in the released app, and a
 * reload mid-playback leaves mpv and its overlay orphaned. macOS gets the standard app, File (so
 * ⌘W closes the window), Edit (so copy and paste work in fields), View and Window menus; Windows
 * and Linux hide the menu bar under the custom title bar, so the released app has none.
 * Development builds keep reload and devtools.
 */
/** The app's window for `w`: the player's controls window (macOS) stands for the main window it sits on. */
function appWindow(w: BrowserWindow | null | undefined): BrowserWindow | null {
  return w && !macControls?.isControls(w) ? w : win;
}

function setAppMenu() {
  const dev = !app.isPackaged;
  if (process.platform !== 'darwin') {
    if (!dev) Menu.setApplicationMenu(null);
    return;
  }
  const devItems: Electron.MenuItemConstructorOptions[] = dev
    ? [{ role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' }]
    : [];
  // File, View and Window act on the window in front. With a video playing that's the controls'
  // window (electron/macControls.ts), which stands for the main one, so these say which window they mean.
  const front = () => appWindow(BrowserWindow.getFocusedWindow());
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      { label: 'File', submenu: [{ label: 'Close Window', accelerator: 'Command+W', click: () => front()?.close() }] },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          ...devItems,
          {
            label: 'Toggle Full Screen',
            accelerator: 'Control+Command+F',
            click: () => {
              const w = front();
              w?.setFullScreen(!w.isFullScreen());
            },
          },
        ],
      },
      {
        role: 'window',
        submenu: [
          { label: 'Minimize', accelerator: 'Command+M', click: () => front()?.minimize() },
          {
            label: 'Zoom',
            click: () => {
              const w = front();
              if (w) w.isMaximized() ? w.unmaximize() : w.maximize();
            },
          },
          { type: 'separator' },
          { role: 'front' },
        ],
      },
    ]),
  );
}

// ---------- Window ----------

const MIN_W = 960;
const MIN_H = 600;

/** The last window position, if it still fits on a connected display (a monitor may have gone). */
function savedBounds(): WindowState | null {
  const w = loadSettings().window;
  if (!w || !(w.width >= MIN_W && w.height >= MIN_H)) return null;
  const visible = screen.getAllDisplays().some(({ workArea: a }) => {
    const overlapW = Math.min(w.x + w.width, a.x + a.width) - Math.max(w.x, a.x);
    const overlapH = Math.min(w.y + w.height, a.y + a.height) - Math.max(w.y, a.y);
    return overlapW >= 200 && overlapH >= 120;
  });
  return visible ? w : null;
}

function rememberBounds(w: BrowserWindow) {
  // Quitting while a video plays: remember the window as it was before it took the picture's shape.
  const b = boundsBeforeFit ?? w.getNormalBounds();
  saveSettings({ ...loadSettings(), window: { ...b, maximized: w.isMaximized() } });
}

/** macOS: the window buttons, centred in the app's 64px header; while a video plays they move up to their usual corner. */
const MAC_BUTTONS = { x: 20, y: 25 };
const MAC_BUTTONS_PLAYING = { x: 16, y: 16 };
let macButtonsAt = MAC_BUTTONS;
/** Puts the window buttons where they belong now. macOS drops the position the window was made with the
 *  first time it comes back from the Dock (they jump to the top-left corner, off the header's line), so
 *  this runs again whenever the window is shown, restored or leaves fullscreen. */
function placeMacButtons(w: BrowserWindow, at = macButtonsAt) {
  macButtonsAt = at;
  if (!w.isDestroyed()) w.setWindowButtonPosition(at);
}

function createWindow() {
  const saved = savedBounds();
  win = new BrowserWindow({
    ...(saved ? { x: saved.x, y: saved.y, width: saved.width, height: saved.height } : { width: 1440, height: 900 }),
    minWidth: MIN_W,
    minHeight: MIN_H,
    backgroundColor: '#0b0c10',
    title: 'Marquee',
    titleBarStyle: 'hidden',
    // macOS: centre the traffic lights in the 64px header (the nav leaves room for them on the left).
    // Windows/Linux: draw the window buttons over the header's right edge, the full 64px header height,
    // so their icons sit on the same line as the header's (the nav leaves room there).
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: MAC_BUTTONS }
      : { titleBarOverlay: { color: '#00000000', symbolColor: '#e8e8ea', height: 64 } }),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.once('ready-to-show', () => {
    if (saved?.maximized) win?.maximize();
    win?.show();
  });
  win.on('close', () => win && rememberBounds(win));
  if (process.platform === 'darwin') {
    const w = win;
    w.on('restore', () => placeMacButtons(w));
    w.on('show', () => placeMacButtons(w));
    w.on('leave-full-screen', () => placeMacButtons(w));
  }
  // Fullscreen started before the picture's size was known: fit once back in the window.
  win.on('leave-full-screen', () => {
    if (win && fitRatio) {
      if (!boundsBeforeFit) boundsBeforeFit = win.getBounds();
      setTimeout(() => win && fitWindow(win), 50);
    }
  });
  win.on('closed', () => {
    win = null;
    macControls = null;
    playback.stop();
  });

  // Open external links in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  loadRenderer(win);

  // macOS 26+: the player's controls get their own view with real Liquid Glass behind them.
  if (process.platform === 'darwin' && glassAvailable()) {
    const devUrl = process.env.VITE_DEV_URL;
    macControls = new MacControls(win, path.join(__dirname, 'preload.js'), `${devUrl || APP_URL}#overlay`);
    const w = win;
    const tell = () => w.webContents.send('mac-player:fullscreen', w.isFullScreen());
    w.on('enter-full-screen', tell);
    w.on('leave-full-screen', tell);
  }
}

ipcMain.handle('session:get', () => currentSession());
ipcMain.handle('session:set', (_e, s: Session | null) => {
  saveSession(s);
  // Someone else's downloads wait for them; the new person's carry on.
  if (s) downloads.kick();
  else downloads.stop();
});
ipcMain.handle('downloads:info', () => downloads.info());
ipcMain.handle('downloads:start', (_e, itemId: string, sourceId?: string) => downloads.start(String(itemId), sourceId ? String(sourceId) : undefined));
ipcMain.handle('downloads:remove', (_e, itemId: string) => downloads.remove(String(itemId)));
ipcMain.handle('downloads:sync', () => downloads.sync());
ipcMain.handle('downloads:local', (_e, itemId: string) => downloads.local(String(itemId)));
ipcMain.handle('downloads:next', (_e, item: unknown) => downloads.nextEpisode(item) ?? null);
ipcMain.on('downloads:position', (_e, itemId: string, ticks: number, synced: boolean) => {
  if (Number.isFinite(ticks)) downloads.savePosition(String(itemId), Number(ticks), !!synced);
});
ipcMain.handle('downloads:show', (_e, itemId?: string) => {
  const local = itemId ? downloads.local(String(itemId)) : null;
  if (local) return shell.showItemInFolder(local.path);
  const e = itemId ? downloads.entry(String(itemId)) : undefined;
  const folder = e?.folder && fs.existsSync(e.folder) ? e.folder : downloadFolder();
  fs.mkdirSync(folder, { recursive: true });
  return void shell.openPath(folder);
});
ipcMain.handle('downloads:choose-folder', async () => {
  const opts: Electron.OpenDialogOptions = {
    title: 'Save Downloads In',
    buttonLabel: 'Choose',
    defaultPath: downloadFolder(),
    properties: ['openDirectory', 'createDirectory'],
  };
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  const folder = r.canceled ? undefined : r.filePaths[0];
  if (!folder) return { folder: null };
  try {
    fs.accessSync(folder, fs.constants.W_OK);
  } catch {
    return { folder: null, error: `Marquee can't save to ${folder}. Choose a folder you can change.` };
  }
  saveSettings({ ...loadSettings(), downloadFolder: folder });
  win?.webContents.send('downloads:changed', downloads.info());
  return { folder };
});
ipcMain.handle('tracks:get', (_e, seriesId: string) => loadSettings().trackMemory?.[seriesId] ?? null);
ipcMain.handle('settings:get', () => {
  const s = loadSettings();
  let mpvFound: string | null = null;
  // Set when this computer can't play at all (not Windows), so Settings says so instead of "not found".
  let mpvUnsupported: string | null = null;
  try {
    mpvFound = resolveMpv();
  } catch (e: any) {
    if (process.platform !== 'win32') mpvUnsupported = e?.message || String(e);
  }
  return { ...s, mpvFound, mpvUnsupported };
});
ipcMain.handle('settings:set', (_e, patch: Partial<Settings>) => {
  const s = { ...loadSettings(), ...patch };
  delete (s as any).mpvFound;
  delete (s as any).mpvUnsupported;
  saveSettings(s);
  return s;
});
ipcMain.handle('player:play', async (_e, req: PlayRequest) => {
  try {
    await playback.play(req);
    return { ok: true };
  } catch (err: any) {
    playback.stop();
    return { ok: false, error: err?.message || String(err), status: typeof err?.status === 'number' ? err.status : undefined };
  }
});
ipcMain.handle('player:stop', () => playback.stop());
const updater = new Updater({
  emit: (s) => {
    if (win && !win.isDestroyed()) win.webContents.send('update:state', s);
  },
  beforeInstall: () => playback.kill(),
});
ipcMain.handle('update:get', () => updater.get());
ipcMain.handle('update:check', () => updater.check());
ipcMain.on('update:install', () => updater.install());

// The controls talk to mpv on Windows, and to the page's player through MacControls on a Mac.
ipcMain.handle('overlay:get-state', (e) => (macControls?.owns(e.sender) ? macControls.getState() : playback.getState()));
ipcMain.on('overlay:cmd', (e, c: OverlayCommand) => (macControls?.owns(e.sender) ? macControls.command(c) : playback.command(c)));
ipcMain.on('overlay:glass', (e, layout: GlassLayout) => (macControls?.owns(e.sender) ? macControls.setGlass(layout) : playback.setGlass(layout)));
ipcMain.on('overlay:pass-through', (e, on: boolean) => macControls?.owns(e.sender) && macControls.passThrough(!!on));
// Mac app: the page's player reports to the controls view, and asks for fullscreen (a page can't
// itself, as the click that asked was in the controls view).
ipcMain.handle('mac-player:native', () => !!macControls);
ipcMain.on('mac-player:active', (_e, on: boolean) => {
  if (!win || process.platform !== 'darwin') return;
  placeMacButtons(win, on ? MAC_BUTTONS_PLAYING : MAC_BUTTONS);
  if (!on) win.setWindowButtonVisibility(true);
  macControls?.setActive(!!on);
});
ipcMain.on('mac-player:state', (_e, s: OverlayState) => macControls?.setState(s));
ipcMain.on('mac-player:set-fullscreen', (_e, on: boolean) => win?.setFullScreen(!!on));
// macOS, Infuse-style: while a video plays the window takes the picture's shape, so there are no
// black bars and the controls float over the video edge to edge. Resizing keeps the shape; closing
// the player puts the window back as it was.
let fitRatio = 0;
let boundsBeforeFit: Electron.Rectangle | null = null;
function fitWindow(w: BrowserWindow) {
  if (!fitRatio || w.isFullScreen() || w.isMaximized()) return;
  const b = w.getBounds();
  const area = screen.getDisplayMatching(b).workArea;
  let width = b.width;
  let height = Math.round(width / fitRatio);
  if (height > area.height) {
    height = area.height;
    width = Math.round(height * fitRatio);
  }
  width = Math.min(width, area.width);
  height = Math.round(width / fitRatio);
  // Keep it centred where it was, and on screen.
  const x = Math.max(area.x, Math.min(Math.round(b.x + (b.width - width) / 2), area.x + area.width - width));
  const y = Math.max(area.y, Math.min(Math.round(b.y + (b.height - height) / 2), area.y + area.height - height));
  w.setBounds({ x, y, width, height }, true);
}
ipcMain.on('window:fit-video', (e, size: { width: number; height: number } | null) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (process.platform !== 'darwin' || !w) return;
  if (!size) {
    fitRatio = 0;
    w.setAspectRatio(0);
    w.setMinimumSize(MIN_W, MIN_H);
    const before = boundsBeforeFit;
    boundsBeforeFit = null;
    if (!before) return;
    // Closing from fullscreen: the window leaves it afterwards, back to the video's shape, so put it back once it has.
    if (w.isFullScreen()) w.once('leave-full-screen', () => setTimeout(() => w.isDestroyed() || w.setBounds(before, true), 50));
    else w.setBounds(before, true);
    return;
  }
  if (!(size.width > 0 && size.height > 0)) return;
  fitRatio = size.width / size.height;
  if (!boundsBeforeFit && !w.isFullScreen()) boundsBeforeFit = w.getBounds();
  // A wide film at the usual width is shorter than the app's minimum height.
  w.setMinimumSize(320, 180);
  w.setAspectRatio(fitRatio);
  fitWindow(w);
});
ipcMain.on('window:buttons', (e, show: boolean) => {
  if (process.platform === 'darwin') appWindow(BrowserWindow.fromWebContents(e.sender))?.setWindowButtonVisibility(!!show);
});

app.on('second-instance', showMainWindow);

if (isFirstInstance)
  app.whenReady().then(async () => {
    protocol.handle(THUMBS_SCHEME, (req) => playback.thumbnailSheet(req.url));
    protocol.handle(APP_SCHEME, serveApp);
    protocol.handle(MEDIA_SCHEME, (req) => downloads.serve(req));
    signServerRequests();
    await loadSession();
    // Downloads left waiting when Marquee last closed carry on.
    downloads.kick();
    setAppMenu();
    createWindow();
    updater.start();
    // Dev-only: preview the player UI with any URL/file mpv can open, no Jellyfin needed.
    const testUrl = process.env.MARQUEE_TEST_URL;
    if (testUrl) playback.playTest(testUrl, 'Big Test Pattern').catch((e) => console.error(e));
  });
app.on('window-all-closed', () => app.quit());
// mpv is a separate program: never leave it running after Marquee has gone.
app.on('will-quit', () => {
  playback.kill();
  // The download in progress carries on from where it stopped next time.
  downloads.stop();
});
