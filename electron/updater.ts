// Keeps Marquee up to date from its GitHub releases.
//
// The installed version (Setup) downloads a new release in the background and
// installs it when Marquee quits, or right away from "Restart to update". The
// portable version can't replace its own .exe while running, so it only says
// that a new version is out and opens the download page.
import { app, shell } from 'electron';
import type { AppUpdater } from 'electron-updater';
import type { UpdateState } from './types';
import { REQUEST_TIMEOUT_MS } from './http';

const REPO = 'GOD-YEH/marquee';
const FIRST_CHECK_MS = 15_000; // after startup, so the first screen isn't slowed down
const CHECK_EVERY_MS = 6 * 60 * 60_000;
/** After a check that failed. */
const AGAIN_MS = 15 * 60_000;

export class Updater {
  private state: UpdateState;
  private readonly mode: 'installer' | 'portable' | 'off';
  /** Dev/testing: MARQUEE_UPDATE_CHECK=<version> runs the portable check unpackaged, as that version. */
  private readonly testAs = process.env.MARQUEE_UPDATE_CHECK;
  private installer?: AppUpdater;
  private timer?: NodeJS.Timeout;

  constructor(private opts: { emit: (s: UpdateState) => void; beforeInstall: () => void }) {
    if (app.isPackaged && process.platform === 'win32') this.mode = process.env.PORTABLE_EXECUTABLE_FILE ? 'portable' : 'installer';
    else this.mode = this.testAs ? 'portable' : 'off';
    this.state = this.mode === 'off' ? { status: 'off' } : { status: 'idle' };
  }

  get() {
    return this.state;
  }

  start() {
    if (this.mode === 'off') return;
    this.checkIn(FIRST_CHECK_MS);
  }

  private checkIn(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.check(), ms);
  }

  async check() {
    const busy = ['checking', 'downloading', 'ready'].includes(this.state.status);
    if (this.mode === 'off' || busy) return;
    if (this.mode === 'portable') await this.checkPortable();
    // Failures also arrive as an 'error' event, which sets the state.
    else await this.loadInstaller().checkForUpdates().catch(() => undefined);
    this.checkIn(this.get().status === 'error' ? AGAIN_MS : CHECK_EVERY_MS);
  }

  /** Installs a downloaded update now (installed version), or opens the download page (portable). */
  install() {
    const s = this.state;
    if (s.status === 'ready' && this.installer) {
      // mpv runs from the app folder; it has to be gone before the installer replaces it.
      this.opts.beforeInstall();
      this.installer.quitAndInstall(true, true);
    } else if (s.status === 'available' && s.url.startsWith(`https://github.com/${REPO}/`)) {
      shell.openExternal(s.url);
    }
  }

  private set(s: UpdateState) {
    this.state = s;
    this.opts.emit(s);
  }

  private loadInstaller() {
    if (this.installer) return this.installer;
    // require, not import(): autoUpdater is a getter, and import() of this CommonJS package doesn't expose it.
    const { autoUpdater: u } = require('electron-updater') as typeof import('electron-updater');
    u.logger = null;
    u.autoDownload = true;
    u.autoInstallOnAppQuit = true;
    u.on('checking-for-update', () => this.set({ status: 'checking' }));
    u.on('update-not-available', () => this.set({ status: 'latest', checkedAt: Date.now() }));
    u.on('update-available', (info) => this.set({ status: 'downloading', version: info.version, percent: 0 }));
    u.on('download-progress', (p) => {
      const s = this.state;
      const percent = Math.floor(p.percent);
      if (s.status === 'downloading' && percent !== s.percent) this.set({ ...s, percent });
    });
    u.on('update-downloaded', (info) => this.set({ status: 'ready', version: info.version }));
    u.on('error', (e) => {
      const s = this.state;
      this.set({ status: 'error', message: `${s.status === 'downloading' ? `Couldn’t download ${s.version}.` : 'Couldn’t check for updates.'} ${reason(e)}` });
      this.checkIn(AGAIN_MS);
    });
    this.installer = u;
    return u;
  }

  private async checkPortable() {
    // The note about a version that's out stays while it's checked again.
    if (this.state.status !== 'available') this.set({ status: 'checking' });
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Marquee' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HttpError: ${res.status}`);
      const release = await res.json();
      const latest = String(release.tag_name || '').replace(/^v/, '');
      const current = this.testAs && /^\d+\.\d+\.\d+/.test(this.testAs) ? this.testAs : app.getVersion();
      if (isNewer(latest, current)) this.set({ status: 'available', version: latest, url: String(release.html_url) });
      else this.set({ status: 'latest', checkedAt: Date.now() });
    } catch (e) {
      if (this.state.status !== 'available') this.set({ status: 'error', message: `Couldn’t check for updates. ${reason(e)}` });
    }
  }
}

/** True when version `a` (like 1.2.3) is newer than `b`. Pre-release tags are ignored. */
export function isNewer(a: string, b: string) {
  const parse = (v: string) => (/^(\d+)\.(\d+)\.(\d+)/.exec(v) || []).slice(1, 4).map(Number);
  const [x, y] = [parse(a), parse(b)];
  if (x.length < 3 || y.length < 3) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/** Why, in words. Chromium, Node and electron-updater have their own: "net::ERR_INTERNET_DISCONNECTED", "fetch failed", "sha512 checksum mismatch, expected …". */
export function reason(e: unknown) {
  const text = String((e as Error)?.message || e || '');
  const status = /HttpError: (\d{3})|status(?: code)?:? (\d{3})/i.exec(text);
  if (status) return `GitHub answered with an error (${status[1] ?? status[2]}).`;
  if (/checksum|integrity|signature|not signed/i.test(text)) return 'The file arrived damaged.';
  if (/ENOSPC/.test(text)) return 'There isn’t enough space.';
  if (/net::|fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|EPIPE|socket|timed? ?out|abort/i.test(text)) return 'Couldn’t reach GitHub. Check your connection.';
  return 'Something went wrong. Try again later.';
}
