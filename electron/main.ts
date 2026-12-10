import { app, BrowserWindow, ipcMain, protocol, safeStorage, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Playback, THUMBS_SCHEME } from './playback';
import { PlayerWindows } from './playerWindow';
import { Updater } from './updater';
import type { GlassLayout, OverlayCommand, PlayRequest, PlayerEvent, Session, Settings } from './types';
import type { AudioChoice, SubChoice, TrackMemory } from './tracks';

// Dev/testing: use a separate profile (settings, saved sign-in) when set, so tests never touch the real one.
if (process.env.MARQUEE_USER_DATA) app.setPath('userData', process.env.MARQUEE_USER_DATA);

// One Marquee per profile: launching it again brings the open window forward instead.
const isFirstInstance = app.requestSingleInstanceLock();
if (!isFirstInstance) app.quit();

// Scrubbing thumbnails reach the overlay through a private scheme (see Playback.thumbnailSheet).
protocol.registerSchemesAsPrivileged([{ scheme: THUMBS_SCHEME, privileges: { standard: true, secure: true } }]);

let win: BrowserWindow | null = null;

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
    fullscreen: s.fullscreen ?? true,
    mpvPath: s.mpvPath,
    playerPrefs: s.playerPrefs,
    trackMemory: s.trackMemory,
  };
  if (!s.deviceId) saveSettings(full);
  return full;
}

function saveSettings(s: Settings) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2));
}

const MAX_REMEMBERED_SHOWS = 300;

/** Saves a show's audio and/or subtitle choice. Parts left undefined keep what was saved before. */
function rememberTracks(seriesId: string, patch: { audio?: AudioChoice; sub?: SubChoice }) {
  const s = loadSettings();
  const all = { ...(s.trackMemory || {}) };
  const next: TrackMemory = { ...all[seriesId], at: Date.now() };
  if (patch.audio) next.audio = patch.audio;
  if (patch.sub) next.sub = patch.sub;
  all[seriesId] = next;
  const ids = Object.keys(all);
  if (ids.length > MAX_REMEMBERED_SHOWS)
    for (const id of ids.sort((a, b) => all[a].at - all[b].at).slice(0, ids.length - MAX_REMEMBERED_SHOWS)) delete all[id];
  saveSettings({ ...s, trackMemory: all });
}

function loadSession(): Session | null {
  try {
    const raw = fs.readFileSync(sessionFile());
    const json = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function saveSession(s: Session | null) {
  if (!s) {
    fs.rmSync(sessionFile(), { force: true });
    return;
  }
  const json = JSON.stringify(s);
  const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(json) : Buffer.from(json, 'utf8');
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(sessionFile(), data);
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
  const devUrl = process.env.VITE_DEV_URL;
  if (devUrl) w.loadURL(hash ? `${devUrl}#${hash}` : devUrl);
  else w.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), hash ? { hash } : undefined);
}

const playerWindows = new PlayerWindows(path.join(__dirname, 'preload.js'), loadRenderer);

const playback = new Playback({
  version: app.getVersion(),
  mpvExe: resolveMpv,
  configDir: () => {
    const dir = bundledMpvDir();
    return fs.existsSync(path.join(dir, 'mpv.conf')) ? dir : undefined;
  },
  deviceId: () => loadSettings().deviceId,
  fullscreen: () => loadSettings().fullscreen,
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
  windows: playerWindows,
  emit,
});

// ---------- Window ----------

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#0b0c10',
    title: 'Marquee',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#e8e8ea', height: 44 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.once('ready-to-show', () => win?.show());
  win.on('closed', () => {
    win = null;
    playback.stop();
  });

  // Open external links in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  loadRenderer(win);
}

ipcMain.handle('session:get', () => loadSession());
ipcMain.handle('session:set', (_e, s: Session | null) => saveSession(s));
ipcMain.handle('tracks:get', (_e, seriesId: string) => loadSettings().trackMemory?.[seriesId] ?? null);
ipcMain.handle('settings:get', () => {
  const s = loadSettings();
  let mpvFound: string | null = null;
  try {
    mpvFound = resolveMpv();
  } catch {
    /* none */
  }
  return { ...s, mpvFound };
});
ipcMain.handle('settings:set', (_e, patch: Partial<Settings>) => {
  const s = { ...loadSettings(), ...patch };
  delete (s as any).mpvFound;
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

ipcMain.handle('overlay:get-state', () => playback.getState());
ipcMain.on('overlay:cmd', (_e, c: OverlayCommand) => playback.command(c));
ipcMain.on('overlay:glass', (_e, layout: GlassLayout) => playback.setGlass(layout));

app.on('second-instance', showMainWindow);

if (isFirstInstance)
  app.whenReady().then(() => {
    protocol.handle(THUMBS_SCHEME, (req) => playback.thumbnailSheet(req.url));
    createWindow();
    updater.start();
    // Dev-only: preview the player UI with any URL/file mpv can open, no Jellyfin needed.
    const testUrl = process.env.MARQUEE_TEST_URL;
    if (testUrl) playback.playTest(testUrl, 'Big Test Pattern').catch((e) => console.error(e));
  });
app.on('window-all-closed', () => app.quit());
// mpv is a separate program: never leave it running after Marquee has gone.
app.on('will-quit', () => playback.kill());
