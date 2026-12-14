// The browser's stand-in for window.marquee (electron/preload.ts), so the
// screens shared with the desktop app run unchanged on the web.
//
// - Sign-in: kept in sessionStorage, so it lasts while the tab is open and is
//   gone when the tab closes (docs/STANDARDS.md: the token is never kept in
//   plain local storage).
// - Settings, player preferences and per-show track choices: localStorage.
// - Playback: the WebPlayer engine (player.ts), shown by PlayerHost.
import { setDeviceName } from '../api/jellyfin';
import type { MarqueeApi } from '../../electron/preload';
import type { PlayerProps, Session, Settings } from '../../electron/types';
import { withChoice } from '../../electron/tracks';
import { WebPlayer } from './player';

const SESSION_KEY = 'marquee:session';
const SETTINGS_KEY = 'marquee:settings';
const VOLUME_KEY = 'marquee:volume';

function read<T>(store: Storage, key: string): T | null {
  try {
    const raw = store.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(store: Storage, key: string, value: unknown) {
  try {
    if (value == null) store.removeItem(key);
    else store.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked (private mode): carry on without saving */
  }
}

function newId() {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '');
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

function loadSettings(): Settings {
  const s = read<Settings>(localStorage, SETTINGS_KEY);
  if (s?.deviceId) return { ...s, fullscreen: !!s.fullscreen };
  const fresh: Settings = { deviceId: newId(), fullscreen: false };
  write(localStorage, SETTINGS_KEY, fresh);
  return fresh;
}

function saveSettings(patch: Partial<Settings>) {
  const next = { ...loadSettings(), ...patch };
  write(localStorage, SETTINGS_KEY, next);
  return next;
}

/** "Chrome on Windows", "Safari on iPhone", ...: the name the server shows for this device. */
export function browserName(ua = navigator.userAgent) {
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Browser';
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X/.test(ua)
          ? 'Mac'
          : /Windows/.test(ua)
            ? 'Windows'
            : /Linux/.test(ua)
              ? 'Linux'
              : '';
  return os ? `${browser} on ${os}` : browser;
}

export const engine = new WebPlayer({
  deviceId: () => loadSettings().deviceId,
  fullscreen: () => loadSettings().fullscreen,
  prefs: () => loadSettings().playerPrefs || {},
  savePref: (prop, value) => {
    const prefs: Partial<PlayerProps> = { ...(loadSettings().playerPrefs || {}) };
    if (value === undefined) delete prefs[prop];
    else (prefs as Record<string, unknown>)[prop] = value;
    saveSettings({ playerPrefs: prefs });
  },
  trackMemory: (seriesId) => loadSettings().trackMemory?.[seriesId],
  rememberTracks: (seriesId, patch) => saveSettings({ trackMemory: withChoice(loadSettings().trackMemory, seriesId, patch) }),
  volume: () => read<{ volume: number; muted: boolean }>(localStorage, VOLUME_KEY) || { volume: 100, muted: false },
  saveVolume: (v) => write(localStorage, VOLUME_KEY, v),
});

const api: MarqueeApi = {
  session: {
    get: async () => read<Session>(sessionStorage, SESSION_KEY),
    set: async (s) => write(sessionStorage, SESSION_KEY, s),
  },
  update: {
    // The web version is whatever the server hosting it serves; there's nothing to update.
    get: async () => ({ status: 'off' }),
    check: async () => undefined,
    install: () => undefined,
    onState: () => () => undefined,
  },
  tracks: {
    get: async (seriesId) => loadSettings().trackMemory?.[seriesId] ?? null,
  },
  settings: {
    get: async () => ({ ...loadSettings(), mpvFound: null, mpvUnsupported: null }),
    set: async (patch) => saveSettings(patch),
  },
  player: {
    play: async (req) => {
      try {
        await engine.play(req);
        return { ok: true };
      } catch (e: any) {
        await engine.stop();
        return { ok: false, error: e?.message || String(e), status: e?.status };
      }
    },
    stop: () => engine.stop(),
    onEvent: (cb) => engine.onEvent(cb),
  },
  overlay: {
    getState: async () => engine.getState(),
    cmd: (c) => engine.command(c),
    // The desktop player blurs the video behind the controls through mpv; the browser does it with CSS.
    glass: () => undefined,
    // Keys reach the controls directly in the page.
    onKey: () => () => undefined,
    onState: (cb) => engine.onState(cb),
  },
};

export function installBridge() {
  setDeviceName(browserName());
  (window as unknown as { marquee: MarqueeApi }).marquee = api;
}
