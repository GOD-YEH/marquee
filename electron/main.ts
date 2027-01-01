import {
  app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, powerMonitor, powerSaveBlocker, protocol, safeStorage, screen, session as electronSession, shell,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import crypto from 'node:crypto';
import { Downloads, MEDIA_SCHEME } from './downloads';
import { onServer } from './http';
import { Playback, THUMBS_SCHEME } from './playback';
import { Superseded } from './playerInfo';
import { savedQuality } from './quality';
import { ReadAhead } from './readAhead';
import { downloadSize } from './smaller';
import { PlayerWindows } from './playerWindow';
import { Updater } from './updater';
import { PICTURE_MODES, type AppCommand, type GlassLayout, type OverlayCommand, type OverlayState, type PlayRequest, type PlayerEvent, type PictureMode, type Session, type Settings, type WindowState } from './types';
import { withChoice, type AudioChoice, type SubChoice } from './tracks';
import { mpvInputConf } from './keys';
import { glide, NEARLY_THERE_MS, restingBounds } from './glide';
import { saveFile } from './saveFile';
import { keepMainWindow, MacControls } from './macControls';
import { MacFullScreen, moveIntoFullScreen } from './macFullScreen';
import { T_FAST } from './motion';
import { endIn } from './objc';
import { inShape, within } from './place';
import { glassAvailable } from './macGlass';

// Dev/testing: use a separate profile (settings, saved sign-in) when set, so tests never touch the real one.
if (process.env.MARQUEE_USER_DATA) app.setPath('userData', process.env.MARQUEE_USER_DATA);

// Windows: the installed app's id (appId in electron-builder.yml), so its windows share the taskbar
// button of its shortcut. The player's window gets it too (playerWindow.ts).
const APP_ID = 'app.marquee.player';
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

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
  // `codeCache`: what the browser made of the app's code is kept, so the next start needn't do it again.
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
  // Downloaded videos, subtitles and artwork (Downloads.serve). Streamed with ranges for seeking, and
  // readable across schemes so the in-page player's upscaling can read the video's frames.
  { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } },
]);

/** Serves a file from dist/ for marquee-app://app/<path>, and nothing outside it. */
function serveApp(req: Request) {
  const notFound = () => new Response('Not found', { status: 404 });
  let file: string;
  try {
    file = path.normalize(path.join(DIST, decodeURIComponent(new URL(req.url).pathname)));
  } catch {
    return notFound(); // an address with a broken %-escape
  }
  if (!file.startsWith(DIST + path.sep)) return notFound();
  return net.fetch(pathToFileURL(file).toString()).catch(notFound);
}

let win: BrowserWindow | null = null;
let macControls: MacControls | null = null;

// ---------- Persistent storage ----------

const dataDir = () => app.getPath('userData');
const settingsFile = () => path.join(dataDir(), 'settings.json');
const sessionFile = () => path.join(dataDir(), 'session.bin');

/** Read from disk once and kept: every picture, video and font request signed for the server asks for these. */
let settingsCache: Settings | null = null;

function loadSettings(): Settings {
  if (settingsCache) return settingsCache;
  let s: Partial<Settings> = {};
  try {
    s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) ?? {};
  } catch {
    /* first run */
  }
  const full: Settings = {
    // Settings this version doesn't know (saved by a newer one) are kept as they are.
    ...s,
    deviceId: s.deviceId || crypto.randomUUID(),
    // Windows' mpv player opens fullscreen by default; the Mac app opens videos in the window,
    // fitted to the picture, as Mac players do.
    fullscreen: s.fullscreen ?? process.platform !== 'darwin',
    pictureMode: PICTURE_MODES.includes(s.pictureMode as PictureMode) ? s.pictureMode : undefined,
    downloadFolder: typeof s.downloadFolder === 'string' && s.downloadFolder ? s.downloadFolder : undefined,
  };
  settingsCache = full;
  if (!s.deviceId) saveSettings(full);
  return full;
}

function saveSettings(s: Settings) {
  settingsCache = s;
  saveFile(settingsFile(), JSON.stringify(s, null, 2));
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

/** Settles once the saved sign-in has been read. The window opens meanwhile: a Mac may ask for the keychain's password first. */
let sessionReady: Promise<void> = Promise.resolve();

/** Reads the saved sign-in, encrypted with the system keychain where there is one. Called once, at start. */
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

/** Writes go one after another, so a quick sign-out and sign-in can't land out of order. Resolves to whether it was saved. */
let sessionWrites: Promise<boolean> = Promise.resolve(true);
function saveSession(s: Session | null): Promise<boolean> {
  sessionCache = s;
  sessionWrites = sessionWrites
    .then(async () => {
      if (!s) {
        await fs.promises.rm(sessionFile(), { force: true });
        return true;
      }
      const json = JSON.stringify(s);
      const data = (await safeStorage.isAsyncEncryptionAvailable()) ? await safeStorage.encryptStringAsync(json) : Buffer.from(json, 'utf8');
      await fs.promises.mkdir(dataDir(), { recursive: true });
      await fs.promises.writeFile(sessionFile(), data);
      return true;
    })
    .catch((e) => {
      console.error('Saving the sign-in failed:', e);
      return false;
    });
  return sessionWrites;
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
  if (!app.isPackaged) console.error('mpv was not found: run "npm run fetch-mpv".');
  throw new Error('Marquee’s video player (mpv) is missing. Reinstall Marquee, or choose your own mpv in Settings.');
}

// ---------- Playback ----------

function showMainWindow() {
  // macOS: Marquee stays open without its window (see window-all-closed).
  if (!win) return void (started && createWindow());
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

const emit = (e: PlayerEvent) => {
  if (win && !win.isDestroyed()) win.webContents.send('player:event', e);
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

const playerWindows = new PlayerWindows(path.join(__dirname, 'preload.js'), APP_ID, loadRenderer);

// ---------- Downloads ----------

/** Where new downloads go: the folder chosen in Settings, else Marquee in Videos (Movies on a Mac). */
const downloadFolder = () => loadSettings().downloadFolder || path.join(app.getPath('videos'), 'Marquee');

/** The sign-in header for the main process's own requests (the only form Jellyfin 12 accepts, with ApiKey). */
const authHeader = (s: Session) =>
  `MediaBrowser Client="Marquee", Device="${process.platform === 'darwin' ? 'Mac' : 'Windows'}", DeviceId="${loadSettings().deviceId}", ` +
  `Version="${app.getVersion()}", Token="${s.token}"`;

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

/**
 * The pages are Marquee's own and need no camera, location or notifications: only fullscreen, and
 * this computer's fonts for styled subtitles that don't bring their own (src/web/PlayerHost.tsx).
 */
function limitPermissions() {
  const allowed = (permission: string) => permission === 'fullscreen' || permission === 'local-fonts';
  electronSession.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(allowed(permission)));
  electronSession.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed(permission));
}

const downloads = new Downloads({
  file: path.join(dataDir(), 'downloads.json'),
  folder: downloadFolder,
  session: currentSession,
  authHeader,
  deviceId: () => loadSettings().deviceId,
  size: () => downloadSize(loadSettings().downloadSize),
  trackMemory: (seriesId) => loadSettings().trackMemory?.[seriesId],
  // The Mac app's in-page player can't read subtitles from inside the file; mpv can.
  saveEmbeddedSubtitles: process.platform === 'darwin',
  emit: (info) => tellDownloads('downloads:changed', info),
  patch: (patch) => tellDownloads('downloads:patch', patch),
  busy: (on) => {
    if (on) downloading ??= powerSaveBlocker.start('prevent-app-suspension');
    else if (downloading != null) {
      powerSaveBlocker.stop(downloading);
      downloading = undefined;
    }
  },
});
/** Keeps the computer from falling asleep while a file comes down (its screen may). */
let downloading: number | undefined;

function tellDownloads(what: string, news: unknown) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send(what, news);
  // How far they are, on the Dock icon or the taskbar button.
  win.setProgressBar(downloads.progress());
}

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
  volume: () => loadSettings().volume ?? { level: 100, muted: false },
  saveVolume: (volume) => saveSettings({ ...loadSettings(), volume }),
  autoplayNext: () => loadSettings().autoplayNext ?? true,
  pictureMode: () => loadSettings().pictureMode ?? 'standard',
  savePictureMode: (mode) => saveSettings({ ...loadSettings(), pictureMode: mode }),
  quality: () => savedQuality(loadSettings().quality),
  windows: playerWindows,
  emit,
  closing: () => win && showMainWindow(),
  local: (itemId) => downloads.local(itemId),
  savePosition: (itemId, ticks, synced) => downloads.savePosition(itemId, ticks, synced),
  nextDownloaded: (item) => downloads.nextEpisode(item),
});

// ---------- Menu ----------

/** The app's window for `w`: the player's controls window (macOS) stands for the main window it sits on. */
function appWindow(w: BrowserWindow | null | undefined): BrowserWindow | null {
  return w && !macControls?.isControls(w) ? w : win;
}

const REPO = 'https://github.com/GOD-YEH/marquee';

/** Menu commands go to the page (src/App.tsx); without a window (macOS), one opens first. */
function pageCommand(command: AppCommand) {
  const send = () => win && !win.isDestroyed() && win.webContents.send('app:command', command);
  if (win) return void (showMainWindow(), send());
  createWindow();
  win!.webContents.once('did-finish-load', () => setTimeout(send, 300));
}

/** Menu commands for the video playing in the page (macOS). */
const playerCommand = (c: OverlayCommand) => win && !win.isDestroyed() && win.webContents.send('mac-player:cmd', c);

/** The Playback menu's items work only while a video is open. */
function enablePlaybackMenu(on: boolean) {
  for (const item of Menu.getApplicationMenu()?.getMenuItemById('playback')?.submenu?.items ?? []) item.enabled = on;
}

/**
 * Electron's default menu ships reload and developer-tools shortcuts in the released app, and a
 * reload mid-playback leaves mpv and its overlay orphaned. macOS gets the menus a Mac app is
 * expected to have (Settings under the app's name, Command-W to close the window, copy and paste in
 * fields, the places to go, playback, help); Windows and Linux hide the menu bar under the custom
 * title bar, so the released app has none. Reload on the Mac asks for what's on the page again
 * (src/App.tsx) and leaves the page itself running. Development builds keep the real reload and devtools.
 */
function setAppMenu() {
  const dev = !app.isPackaged;
  if (process.platform !== 'darwin') {
    if (!dev) Menu.setApplicationMenu(null);
    return;
  }
  const devItems: Electron.MenuItemConstructorOptions[] = dev
    ? [{ role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' }]
    : [];
  // File, View and Window act on the window in front. With a video playing that's the controls'
  // window (electron/macControls.ts), which stands for the main one, so these say which window they mean.
  const front = () => appWindow(BrowserWindow.getFocusedWindow());
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        role: 'appMenu',
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { label: 'Settings…', accelerator: 'Command+,', click: () => pageCommand('settings') },
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      { label: 'File', submenu: [{ label: 'Close Window', accelerator: 'Command+W', click: () => front()?.close() }] },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          ...devItems,
          { label: 'Reload', accelerator: 'Command+R', click: () => pageCommand('reload') },
          { type: 'separator' },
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
        label: 'Go',
        submenu: [
          { label: 'Back', accelerator: 'Command+[', click: () => pageCommand('back') },
          { type: 'separator' },
          { label: 'Home', accelerator: 'Command+1', click: () => pageCommand('home') },
          { label: 'Favorites', accelerator: 'Command+2', click: () => pageCommand('favorites') },
          { label: 'Downloads', accelerator: 'Command+3', click: () => pageCommand('downloads') },
          { label: 'Search', accelerator: 'Command+F', click: () => pageCommand('search') },
        ],
      },
      {
        label: 'Playback',
        id: 'playback',
        submenu: [
          { label: 'Play or Pause', enabled: false, click: () => playerCommand({ type: 'toggle-pause' }) },
          { label: 'Back 10 Seconds', enabled: false, click: () => playerCommand({ type: 'seek-rel', by: -10 }) },
          { label: 'Forward 10 Seconds', enabled: false, click: () => playerCommand({ type: 'seek-rel', by: 10 }) },
          { type: 'separator' },
          { label: 'Next Episode', enabled: false, click: () => playerCommand({ type: 'next' }) },
          { type: 'separator' },
          { label: 'Close Video', accelerator: 'Command+.', enabled: false, click: () => playerCommand({ type: 'stop' }) },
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
      {
        role: 'help',
        submenu: [
          { label: 'Marquee Help', click: () => void shell.openExternal(`${REPO}#readme`) },
          { label: 'Release Notes', click: () => void shell.openExternal(`${REPO}/releases/tag/v${app.getVersion()}`) },
          { label: 'Report a Problem', click: () => void shell.openExternal(`${REPO}/issues/new`) },
        ],
      },
    ]),
  );
}

// ---------- Window ----------

const MIN_W = 960;
const MIN_H = 600;

/** The last window position, if it's still on a connected display (a monitor may have gone), and no bigger than that. */
function savedBounds(): WindowState | null {
  const w = loadSettings().window;
  if (!w || !(w.width >= MIN_W && w.height >= MIN_H)) return null;
  const visible = screen.getAllDisplays().some(({ workArea: a }) => {
    const overlapW = Math.min(w.x + w.width, a.x + a.width) - Math.max(w.x, a.x);
    const overlapH = Math.min(w.y + w.height, a.y + a.height) - Math.max(w.y, a.y);
    return overlapW >= 200 && overlapH >= 120;
  });
  if (!visible) return null;
  const { workArea } = screen.getDisplayMatching(w);
  return w.width > workArea.width || w.height > workArea.height ? { ...w, ...within(w, workArea) } : w;
}
/** The first window's size, in the middle of the screen: less on one that's smaller than that. */
function firstSize() {
  const { width, height } = screen.getPrimaryDisplay().workArea;
  return { width: Math.min(1440, width), height: Math.min(900, height) };
}

function rememberBounds(w: BrowserWindow) {
  // Quitting while a video plays, or in full screen after one: remember the window as it was before it took the picture's shape.
  const b = boundsBeforeFit ?? landsAt ?? (w.isMaximized() || w.isFullScreen() ? w.getNormalBounds() : restingBounds(w));
  saveSettings({ ...loadSettings(), window: { ...b, maximized: w.isMaximized() } });
}

/** macOS: the window buttons, in the middle of the app's 64px header, and of the player's top line. */
const MAC_BUTTONS = { x: 20, y: 25 };
/** Puts the window buttons where they belong. macOS drops the position the window was made with the
 *  first time it comes back from the Dock (they jump to the top-left corner, off the header's line), so
 *  this runs again whenever the window is shown, restored or leaves fullscreen. */
function placeMacButtons(w: BrowserWindow) {
  if (!w.isDestroyed()) w.setWindowButtonPosition(MAC_BUTTONS);
}

/** The page has stopped (a crash: out of memory, a graphics fault). It opens again by itself, and asks if that doesn't help. */
function recoverFromCrashes(w: BrowserWindow) {
  let last = 0;
  w.webContents.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit' || w.isDestroyed()) return;
    console.error('The page stopped:', details.reason, details.exitCode);
    // The Mac's player lived in that page: put its window and controls away.
    if (process.platform === 'darwin') playerClosed(w);
    const again = Date.now() - last < 30_000;
    last = Date.now();
    if (!again) return w.webContents.reload();
    const choice = dialog.showMessageBoxSync(w, {
      type: 'error',
      message: 'Marquee keeps stopping',
      detail: 'Open it again, or quit and restart your computer if this goes on.',
      buttons: ['Open Again', 'Quit'],
      cancelId: 1,
    });
    if (choice === 0) w.webContents.reload();
    else app.quit();
  });
}

/**
 * The window comes up with the app in it, not before: that's as soon as the page says so. After this long without a word
 * it comes all the same: a Mac may be asking about the keychain, and the page says what it waits for.
 */
const DRAWN_MS = 500;

function createWindow() {
  const saved = savedBounds();
  if (process.platform === 'darwin') {
    moveIntoFullScreen();
    keepMainWindow();
  }
  win = new BrowserWindow({
    ...(saved ? { x: saved.x, y: saved.y, width: saved.width, height: saved.height } : firstSize()),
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
      // The Mac plays videos in the page (src/web/player.ts): this lets it choose among a file's own sound tracks.
      ...(process.platform === 'darwin' && { enableBlinkFeatures: 'AudioVideoTracks' }),
    },
  });
  const w = win;
  const shown = new Promise<void>((done) => {
    w.webContents.ipc.once('window:drawn', () => done());
    w.once('ready-to-show', () => setTimeout(done, DRAWN_MS));
  });
  void shown.then(() => {
    if (w.isDestroyed()) return;
    if (saved?.maximized) w.maximize();
    w.show();
  });
  win.on('close', () => win && rememberBounds(win));
  if (process.platform === 'darwin') {
    w.on('restore', () => placeMacButtons(w));
    w.on('show', () => placeMacButtons(w));
    w.on('leave-full-screen', () => placeMacButtons(w));
    const tell = () => w.webContents.send('mac-player:fullscreen', w.isFullScreen());
    w.on('enter-full-screen', tell);
    w.on('leave-full-screen', tell);
    const aside = () => {
      if (!fitRatio || !buttonsShown) return;
      (macControls?.page ?? w.webContents).send('overlay:turning', 'aside');
      // As long as they take to (src/overlay/turn.ts).
      return new Promise((done) => setTimeout(done, T_FAST));
    };
    const going = (to: Electron.Rectangle | null, drawn?: Promise<unknown>) => {
      if (macControls) to && macControls.going(to, drawn);
      else if (to) w.webContents.send('overlay:turning', 'gone');
      w.webContents.send('mac-player:going', to && { width: to.width, height: to.height });
    };
    new MacFullScreen(w, { picture: () => fitRatio, landing, aside, going });
  }
  // Fullscreen started before the picture's size was known: fit once back in the window.
  win.on('leave-full-screen', () => {
    if (win && fitRatio) {
      if (!boundsBeforeFit) boundsBeforeFit = restingBounds(win);
      setTimeout(() => win && fitWindow(win), 50);
    }
  });
  win.on('closed', () => {
    win = null;
    macControls = null;
    fitRatio = 0;
    boundsBeforeFit = null;
    enablePlaybackMenu(false);
    playback.stop();
    readAhead.close();
  });
  recoverFromCrashes(win);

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
  }
}

ipcMain.handle('session:get', async () => {
  await sessionReady;
  return currentSession();
});
ipcMain.handle('session:set', (_e, s: Session | null) => {
  const saved = saveSession(s);
  // Someone else's downloads wait for them; the new person's go on.
  if (s) downloads.resume();
  else downloads.stop();
  return saved;
});
ipcMain.handle('downloads:info', () => downloads.info());
ipcMain.handle('downloads:start', (_e, itemId: string, sourceId?: string, tracks?: { audioIndex?: number; subtitleIndex?: number }) => {
  const number = (n: unknown) => (Number.isInteger(n) ? Number(n) : undefined);
  return downloads.start(String(itemId), sourceId ? String(sourceId) : undefined, { audioIndex: number(tracks?.audioIndex), subtitleIndex: number(tracks?.subtitleIndex) });
});
ipcMain.handle('downloads:follow', (_e, seriesId: string, on: boolean) => downloads.follow(String(seriesId), !!on));
const some = (ids: unknown) => (Array.isArray(ids) ? ids.map(String) : []);
ipcMain.handle('downloads:pause', (_e, itemIds: string[]) => downloads.pause(some(itemIds)));
ipcMain.handle('downloads:resume', (_e, itemIds: string[]) => downloads.goOn(some(itemIds)));
ipcMain.handle('downloads:remove', (_e, itemIds: string[]) => downloads.remove(some(itemIds)));
ipcMain.handle('downloads:sync', (_e, closed?: boolean) => downloads.sync(!!closed));
ipcMain.handle('downloads:local', (_e, itemId: string) => downloads.local(String(itemId)));
ipcMain.handle('downloads:next', (_e, item: unknown) => downloads.nextEpisode(item) ?? null);
ipcMain.on('downloads:position', (_e, itemId: string, ticks: number, synced: boolean) => {
  if (Number.isFinite(ticks)) downloads.savePosition(String(itemId), Number(ticks), !!synced);
});
ipcMain.handle('downloads:show', async (_e, itemId?: string): Promise<string | null> => {
  const local = itemId ? await downloads.local(String(itemId)) : null;
  if (local) return (shell.showItemInFolder(local.path), null);
  const e = itemId ? downloads.entry(String(itemId)) : undefined;
  const folder = e?.folder && fs.existsSync(e.folder) ? e.folder : downloadFolder();
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch {
    // The drive isn't connected, or the folder can't be made there.
    return `Marquee can’t open ${folder}. Check that its drive is connected.`;
  }
  return (await shell.openPath(folder)) ? `Marquee can’t open ${folder}.` : null;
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
    return { folder: null, error: `Marquee can’t save to ${folder}. Choose a folder you can change.` };
  }
  saveSettings({ ...loadSettings(), downloadFolder: folder });
  tellDownloads('downloads:changed', downloads.info());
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
    // Closed while it was opening, or another video was started since: nothing went wrong.
    if (err instanceof Superseded) return { ok: true };
    playback.stop();
    return { ok: false, error: err?.message || String(err), status: typeof err?.status === 'number' ? err.status : undefined };
  }
});
ipcMain.on('player:prepare', (_e, req: PlayRequest) => void playback.prepare(req));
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
ipcMain.on('overlay:listening', (e) => !macControls?.owns(e.sender) && playerWindows.listening());
ipcMain.on('overlay:cmd', (e, c: OverlayCommand) => (macControls?.owns(e.sender) ? macControls.command(c) : playback.command(c)));
ipcMain.on('overlay:glass', (e, layout: GlassLayout) => (macControls?.owns(e.sender) ? macControls.setGlass(layout) : playback.setGlass(layout)));
ipcMain.on('overlay:emptied', (e) => macControls?.owns(e.sender) && macControls.emptied());
ipcMain.on('overlay:pass-through', (e, on: boolean) => macControls?.owns(e.sender) && macControls.passThrough(!!on));
// Mac app: the page's player reports to the controls view, and asks for fullscreen (a page can't
// itself, as the click that asked was in the controls view).
ipcMain.handle('mac-player:native', () => !!macControls);
ipcMain.on('mac-player:active', (_e, on: boolean) => {
  if (!win || process.platform !== 'darwin') return;
  if (!on) return playerClosed(win, false);
  enablePlaybackMenu(true);
  keepAwake(true);
  macControls?.setActive(true);
});
/** macOS: the in-page player has closed (or its page crashed, when `reshape` puts the window back too). */
function playerClosed(w: BrowserWindow, reshape = true) {
  buttonsShown = true;
  w.setWindowButtonVisibility(true);
  placeMacButtons(w);
  enablePlaybackMenu(false);
  keepAwake(false);
  readAhead.close();
  macControls?.setActive(false);
  if (reshape) unfitWindow(w);
}
/**
 * macOS: the screen stays on while a video plays. A page's video keeps it on by itself, but not
 * surely once the upscaler's canvas covers the video. Off while paused, as in any player.
 */
let awake = -1;
function keepAwake(on: boolean) {
  if (on === awake >= 0) return;
  if (on) awake = powerSaveBlocker.start('prevent-display-sleep');
  else {
    powerSaveBlocker.stop(awake);
    awake = -1;
  }
}
/**
 * macOS: a video's file on its way from the server to the page's player, which keeps too little of it by
 * itself. The page asks for marquee-media://stream/<bits a second>/Videos/…, the rest as on the server, and for
 * marquee-media://soon/… when it isn't playing yet.
 */
const readAhead = new ReadAhead((url, range, signal) => net.fetch(url, { headers: { Range: range, 'Accept-Encoding': 'identity' }, cache: 'no-store', signal }));
async function serveStream(req: Request): Promise<Response> {
  const s = currentSession();
  const { host, pathname, search } = new URL(req.url);
  const [, bits, file] = /^\/(\d+)(\/Videos\/[^/]+\/stream)$/.exec(pathname) ?? [];
  if (!s || !file) return new Response(null, { status: 404 });
  // signServerRequests adds the sign-in to what this asks for.
  return readAhead.serve(s.server + file + search, Number(bits), req.headers.get('range'), host === 'soon').catch(() => Response.error());
}
ipcMain.handle('mac-player:kept', () => readAhead.kept);
ipcMain.on('mac-player:state', (_e, s: OverlayState) => macControls?.setState(s));
ipcMain.on('mac-player:playing', (_e, on: boolean) => process.platform === 'darwin' && keepAwake(!!on));
ipcMain.on('mac-player:set-fullscreen', (_e, on: boolean) => win?.setFullScreen(!!on));
ipcMain.handle('mac-player:is-fullscreen', () => !!win?.isFullScreen());
// macOS, Infuse-style: while a video plays the window takes the picture's shape, so there are no
// black bars and the controls float over the video edge to edge. Resizing keeps the shape; closing
// the player puts the window back as it was.
let fitRatio = 0;
let boundsBeforeFit: Electron.Rectangle | null = null;
function fitWindow(w: BrowserWindow): boolean {
  if (!fitRatio || w.isFullScreen() || macControls?.turning || w.isMaximized()) return false;
  return glide(w, fitted(restingBounds(w)));
}
/** A place for the window in the picture's shape: as wide as `b`, if the screen has room for that. */
const fitted = (b: Electron.Rectangle) => inShape(b, fitRatio, screen.getDisplayMatching(b).workArea);
/** A video was closed in full screen: the window's place from before it, for when it leaves full screen too. */
let landsAt: Electron.Rectangle | null = null;
/** Where the window belongs when it leaves full screen, having been at `before`: in the picture's shape if a video plays. */
function landing(before: Electron.Rectangle): Electron.Rectangle {
  if (!fitRatio) return landsAt ?? before;
  boundsBeforeFit ??= landsAt ?? before;
  return fitted(before);
}
/** The window back as it was before the video. */
function unfitWindow(w: BrowserWindow) {
  fitRatio = 0;
  w.setAspectRatio(0);
  const before = boundsBeforeFit;
  boundsBeforeFit = null;
  // The least it can be, only once it's there: a wide film's window is lower than that, and would jump to it.
  const least = () => w.setMinimumSize(MIN_W, MIN_H);
  if (!before) return least();
  // Closed in full screen: the window leaves that afterwards (or later, if it was there before the video), and goes there.
  if (!w.isFullScreen() && !macControls?.turning) return void glide(w, before, least);
  landsAt = before;
  w.once('leave-full-screen', () => {
    landsAt = null;
    // A video that has started since has its own shape for the window.
    if (!fitRatio) setTimeout(() => w.isDestroyed() || glide(w, before, least), 50);
  });
}
ipcMain.on('window:fit-video', (e, size: { width: number; height: number } | null) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (process.platform !== 'darwin' || !w) return;
  if (!size) return unfitWindow(w);
  if (!(size.width > 0 && size.height > 0)) return;
  const ratio = size.width / size.height;
  // The file says the same as the server did before it: the window is on its way there, or there.
  if (Math.abs(ratio - fitRatio) < 0.0005) return;
  fitRatio = ratio;
  if (!boundsBeforeFit && !w.isFullScreen()) boundsBeforeFit = restingBounds(w);
  // A wide film at the usual width is shorter than the app's minimum height.
  w.setMinimumSize(320, 180);
  w.setAspectRatio(fitRatio);
  const onItsWay = fitWindow(w);
  macControls?.settleIn(onItsWay ? NEARLY_THERE_MS : 0);
});
/** macOS: whether the window's own buttons show. While a video plays they come and go with its controls. */
let buttonsShown = true;
ipcMain.on('window:buttons', (e, show: boolean) => {
  const w = process.platform === 'darwin' && appWindow(BrowserWindow.fromWebContents(e.sender));
  if (!w) return;
  buttonsShown = !!show;
  w.setWindowButtonVisibility(!!show);
  // macOS puts back at its own place what was away while the window changed.
  if (show) placeMacButtons(w);
});

app.on('second-instance', openAgain);
// macOS: a click on the Dock icon brings the window back after it was closed.
app.on('activate', () => {
  if (started) openAgain();
});
/** Someone opened Marquee while it's running, or just as it quits: then it starts afresh once it's gone. */
function openAgain() {
  if (leaving) app.relaunch();
  else showMainWindow();
}
/** The first window has been made (before that, showing one is startup's job). */
let started = false;

if (isFirstInstance)
  app.whenReady().then(async () => {
    // The app is dark whatever the computer's own look: so are its tooltips, menus and dialogs.
    nativeTheme.themeSource = 'dark';
    protocol.handle(THUMBS_SCHEME, (req) => playback.thumbnailSheet(req.url));
    protocol.handle(APP_SCHEME, serveApp);
    protocol.handle(MEDIA_SCHEME, (req) => (/^(stream|soon)$/.test(new URL(req.url).host) ? serveStream(req) : downloads.serve(req)));
    signServerRequests();
    limitPermissions();
    // The saved sign-in is read while the window opens (`session:get` waits for it): on a Mac the
    // keychain may ask for a password first, and nothing would show until it was answered.
    // Downloads left waiting when Marquee last closed carry on after that.
    sessionReady = loadSession();
    void sessionReady.then(() => downloads.resume());
    setAppMenu();
    createWindow();
    started = true;
    updater.start();
    powerMonitor.on('shutdown', () => (poweringOff = true));
    // One that was cut off by the computer falling asleep needn't wait its turn to try again.
    powerMonitor.on('resume', () => downloads.resume());
    // Dev-only: preview the player UI with any URL/file mpv can open, no Jellyfin needed.
    const testUrl = process.env.MARQUEE_TEST_URL;
    if (testUrl) playback.playTest(testUrl, 'Big Test Pattern').catch((e) => console.error(e));
  });
// A drive may have come or gone meanwhile, or a downloaded file been moved.
app.on('browser-window-focus', () => void downloads.look());
// On a Mac an app stays open without a window (downloads carry on, and the Dock icon opens it again).
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
/** How long quitting waits for the server to hear where the video stopped. */
const LAST_WORD_MS = 2_000;
let leaving = false;
/** The computer is shutting down or logging out, which must not be held up. */
let poweringOff = false;
app.on('before-quit', (e) => {
  if (leaving) return;
  leaving = true;
  // On a Mac the page plays the video (src/macPlayer.ts); its stop() resolves once the server knows.
  const inPage = process.platform === 'darwin' && win ? win.webContents.executeJavaScript('window.marquee?.player.stop()') : null;
  const heard = inPage ?? playback.finish();
  if (!heard || poweringOff) return;
  e.preventDefault();
  // Gone from the screen at once all the same.
  if (win && !win.isFullScreen()) win.hide();
  void Promise.race([heard, new Promise((r) => setTimeout(r, LAST_WORD_MS))])
    .catch(() => undefined)
    .then(() => app.quit());
});
// mpv is a separate program: never leave it running after Marquee has gone.
app.on('will-quit', () => {
  playback.kill();
  // The download in progress goes on from where it stopped next time.
  downloads.stop();
});
/** How long Marquee may take to end once everything is saved and its windows have gone, in seconds. */
const GONE_S = 5;
// Electron waits for all its threads, and one that has asked a Mac's keychain for something waits until someone has
// answered macOS's question about it. Marquee would stay on without a window, and couldn't be opened again.
app.on('quit', () => process.platform === 'darwin' && endIn(GONE_S));
