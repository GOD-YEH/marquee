// The desktop app on macOS plays video with the web version's in-page player (src/web/player.ts),
// because mpv is only wired up on Windows (electron/win32.ts). Sign-in, settings, updates and
// remembered tracks stay with Electron; this builds window.marquee from the preload's API
// (window.marqueeNative) with the in-page player and controls in place of mpv's.
import type { MarqueeApi } from '../electron/preload';
import type { PlayerProps, Settings } from '../electron/types';
import { savedQuality } from '../electron/quality';
import { withChoice } from '../electron/tracks';
import { setDeviceName } from './api/jellyfin';
import { WebPlayer } from './web/player';
import { inPagePlayerApi } from './web/playerApi';

const VOLUME_KEY = 'marquee:volume';

export async function installMacPlayer(native: MarqueeApi): Promise<{ engine: WebPlayer; nativeControls: boolean }> {
  // macOS 26 and later: the controls are drawn in their own view over real Liquid Glass
  // (electron/macControls.ts), and this page only plays the video.
  const nativeControls = await native.macPlayer.nativeControls();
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

  /** Whether the player put the window in full screen, so closing it takes it back out. */
  let itsDoing = false;
  const setFullScreen = (on: boolean) => {
    itsDoing = on;
    native.macPlayer.setFullScreen(on);
  };

  const engine = new WebPlayer({
    // The main process adds the sign-in header to the page's requests to the server.
    signsRequests: true,
    // And it reads the file ahead, minutes of it, for a connection that comes and goes.
    readAhead: {
      address: (path, bits, soon) => `marquee-media://${soon ? 'soon' : 'stream'}/${Math.round(bits)}${path}`,
      kept: native.macPlayer.kept,
    },
    deviceId: () => settings.deviceId,
    // Full screen is the window's: the player's button, its keys, the green button and the menu are all about the same one.
    fullscreen: () => !!settings.fullscreen,
    setFullScreen,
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
    upscaling: () => settings.upscaling ?? true,
    saveUpscaling: (on) => save({ upscaling: on }),
    pictureMode: () => settings.pictureMode ?? 'standard',
    quality: () => savedQuality(settings.quality),
    savePictureMode: (mode) => save({ pictureMode: mode }),
    skipPrefs: () => settings.skip ?? {},
    autoplayNext: () => settings.autoplayNext ?? true,
    playing: (on) => native.macPlayer.playing(on),
    // Like Infuse, the window takes the shape of the picture while a video plays.
    videoSize: (size) => native.overlay.fitVideo(size),
    // Downloads play from this computer (electron/downloads.ts serves them to the page).
    local: (itemId) => native.downloads?.local(itemId) ?? Promise.resolve(null),
    savePosition: (itemId, ticks, synced) => native.downloads?.savePosition(itemId, ticks, synced),
    nextDownloaded: (item) => native.downloads?.nextEpisode(item) ?? Promise.resolve(null),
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
    overlay: {
      ...inPage.overlay,
      windowButtons: native.overlay.windowButtons,
      fitVideo: native.overlay.fitVideo,
      // Before macOS 26 the controls are in this page.
      onTurning: native.overlay.onTurning,
    },
  };
  let fullScreen = false;
  native.macPlayer.onFullScreen((on) => {
    fullScreen = on;
    engine.setFullscreen(on);
  });
  native.macPlayer.onGoing((to) => engine.goes(to));
  engine.onActive((on) => {
    if (on) return;
    if (itsDoing && fullScreen) setFullScreen(false);
    itsDoing = false;
  });
  setDeviceName('Mac');
  if (nativeControls) relayToControls(native, engine);
  // The window's buttons move to their usual corner while a video plays (and the controls view shows).
  engine.onActive((on) => native.macPlayer.active(on));
  return { engine, nativeControls };
}

/** Passes the player's state to the controls view, and its commands back to the player. */
function relayToControls(native: MarqueeApi, engine: WebPlayer) {
  engine.onState((s) => native.macPlayer.state(s));
  // The main process still has the last video's: this one's is there before the controls start.
  engine.onActive((on) => on && native.macPlayer.state(engine.getState()));
  native.macPlayer.onCommand((c) => engine.command(c));
}
