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

  const engine = new WebPlayer({
    // The main process adds the sign-in header to the page's requests to the server.
    signsRequests: true,
    deviceId: () => settings.deviceId,
    // With native controls, fullscreen is the window's (below); a page can only go fullscreen
    // straight after a click in it, and the clicks land in the controls view.
    fullscreen: () => !nativeControls && !!settings.fullscreen,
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
    overlay: { ...inPage.overlay, windowButtons: native.overlay.windowButtons, fitVideo: native.overlay.fitVideo },
  };
  setDeviceName('Mac');
  if (nativeControls) relayToControls(native, engine, () => settings);
  // The window's buttons move to their usual corner while a video plays (and the controls view shows).
  engine.onActive((on) => native.macPlayer.active(on));
  return { engine, nativeControls };
}

/** Passes the player's state to the controls view, and its commands back to the player. */
function relayToControls(native: MarqueeApi, engine: WebPlayer, settings: () => Settings) {
  let fullscreen = false;
  /** Whether the player put the window in fullscreen, so closing it should take it back out. */
  let playerFullscreen = false;
  const setFullScreen = (on: boolean) => {
    playerFullscreen = on;
    native.macPlayer.setFullScreen(on);
  };
  engine.onState((s) => native.macPlayer.state(s));
  engine.onActive((on) => {
    // The controls view may still hold the last video's state: give it this one's at once. Once closed it isn't
    // waiting for anything: its spinner would be there from the start for the next one.
    const now = engine.getState();
    native.macPlayer.state(on ? now : { ...now, loading: false });
    if (on && settings().fullscreen && !fullscreen) setFullScreen(true);
    if (!on && playerFullscreen && fullscreen) setFullScreen(false);
    if (!on) playerFullscreen = false;
  });
  native.macPlayer.onFullScreen((on) => {
    fullscreen = on;
    engine.setFullscreen(on);
  });
  native.macPlayer.onCommand((c) => {
    if (c.type === 'fullscreen') setFullScreen(!fullscreen);
    else engine.command(c);
  });
}
