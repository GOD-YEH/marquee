// The desktop app on macOS plays video with the web version's in-page player (src/web/player.ts),
// because mpv is only wired up on Windows (electron/win32.ts). Sign-in, settings, updates and
// remembered tracks stay with Electron; this builds window.marquee from the preload's API
// (window.marqueeNative) with the in-page player and controls in place of mpv's.
import type { MarqueeApi } from '../electron/preload';
import type { PlayerProps, Settings } from '../electron/types';
import { withChoice } from '../electron/tracks';
import { setDeviceName } from './api/jellyfin';
import { WebPlayer } from './web/player';
import { inPagePlayerApi } from './web/playerApi';

const VOLUME_KEY = 'marquee:volume';

export async function installMacPlayer(native: MarqueeApi): Promise<WebPlayer> {
  // The player asks for settings synchronously, so it reads a copy. The copy is refreshed before
  // every video, because Settings may have changed it (subtitle style, fullscreen) in the meantime.
  let settings: Settings = await native.settings.get();
  const refresh = async () => {
    settings = await native.settings.get();
  };
  const save = (patch: Partial<Settings>) => {
    settings = { ...settings, ...patch };
    void native.settings.set(patch);
  };

  const engine = new WebPlayer({
    deviceId: () => settings.deviceId,
    fullscreen: () => !!settings.fullscreen,
    prefs: () => settings.playerPrefs || {},
    savePref: (prop, value) => {
      const prefs: Partial<PlayerProps> = { ...(settings.playerPrefs || {}) };
      if (value === undefined) delete prefs[prop];
      else (prefs as Record<string, unknown>)[prop] = value;
      save({ playerPrefs: prefs });
    },
    trackMemory: (seriesId) => settings.trackMemory?.[seriesId],
    rememberTracks: (seriesId, patch) => save({ trackMemory: withChoice(settings.trackMemory, seriesId, patch) }),
    volume: () => {
      try {
        return JSON.parse(localStorage.getItem(VOLUME_KEY) || '') as { volume: number; muted: boolean };
      } catch {
        return { volume: 100, muted: false };
      }
    },
    saveVolume: (v) => localStorage.setItem(VOLUME_KEY, JSON.stringify(v)),
    // Like Infuse, the window takes the shape of the picture while a video plays.
    videoSize: (size) => native.overlay.fitVideo(size),
  });

  const inPage = inPagePlayerApi(engine);
  window.marquee = {
    ...native,
    // Settings shows the in-page player's note instead of mpv's rows (src/screens/Settings.tsx).
    settings: {
      get: async () => ({ ...(await native.settings.get()), mpvFound: null, mpvUnsupported: null }),
      set: native.settings.set,
    },
    player: {
      ...inPage.player,
      play: async (req) => {
        await refresh();
        return inPage.player.play(req);
      },
    },
    overlay: { ...inPage.overlay, windowButtons: native.overlay.windowButtons, fitVideo: native.overlay.fitVideo },
  };
  setDeviceName('Mac');
  return engine;
}
