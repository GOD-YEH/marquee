import { contextBridge, ipcRenderer } from 'electron';
import type { GlassLayout, OverlayCommand, OverlayState, PlayRequest, PlayerEvent, Session, Settings } from './types';
import type { TrackMemory } from './tracks';
import type { UpdateState } from './types';

const api = {
  session: {
    get: (): Promise<Session | null> => ipcRenderer.invoke('session:get'),
    set: (s: Session | null): Promise<void> => ipcRenderer.invoke('session:set', s),
  },
  update: {
    get: (): Promise<UpdateState> => ipcRenderer.invoke('update:get'),
    check: (): Promise<void> => ipcRenderer.invoke('update:check'),
    /** Restart into a downloaded update, or open the download page (portable). */
    install: () => ipcRenderer.send('update:install'),
    onState: (cb: (s: UpdateState) => void) => {
      const fn = (_: unknown, s: UpdateState) => cb(s);
      ipcRenderer.on('update:state', fn);
      return () => {
        ipcRenderer.off('update:state', fn);
      };
    },
  },
  tracks: {
    /** The audio/subtitle choice remembered for a show, if any. */
    get: (seriesId: string): Promise<TrackMemory | null> => ipcRenderer.invoke('tracks:get', seriesId),
  },
  settings: {
    get: (): Promise<Settings & { mpvFound: string | null; mpvUnsupported: string | null }> => ipcRenderer.invoke('settings:get'),
    set: (patch: Partial<Settings>): Promise<Settings> => ipcRenderer.invoke('settings:set', patch),
  },
  player: {
    /** `status` is the server's HTTP status when a request failed (401 = signed out). */
    play: (req: PlayRequest): Promise<{ ok: boolean; error?: string; status?: number }> => ipcRenderer.invoke('player:play', req),
    stop: (): Promise<void> => ipcRenderer.invoke('player:stop'),
    onEvent: (cb: (e: PlayerEvent) => void) => {
      const fn = (_: unknown, e: PlayerEvent) => cb(e);
      ipcRenderer.on('player:event', fn);
      return () => {
        ipcRenderer.off('player:event', fn);
      };
    },
  },
  /** Mac app only: its in-page player and the controls view above it (electron/macControls.ts). */
  macPlayer: {
    /** Whether the controls are drawn in their own view over real Liquid Glass (macOS 26 and later). */
    nativeControls: (): Promise<boolean> => ipcRenderer.invoke('mac-player:native'),
    active: (on: boolean) => ipcRenderer.send('mac-player:active', on),
    state: (s: OverlayState) => ipcRenderer.send('mac-player:state', s),
    setFullScreen: (on: boolean) => ipcRenderer.send('mac-player:set-fullscreen', on),
    onCommand: (cb: (c: OverlayCommand) => void) => {
      const fn = (_: unknown, c: OverlayCommand) => cb(c);
      ipcRenderer.on('mac-player:cmd', fn);
      return () => {
        ipcRenderer.off('mac-player:cmd', fn);
      };
    },
    onFullScreen: (cb: (on: boolean) => void) => {
      const fn = (_: unknown, on: boolean) => cb(on);
      ipcRenderer.on('mac-player:fullscreen', fn);
      return () => {
        ipcRenderer.off('mac-player:fullscreen', fn);
      };
    },
  },
  overlay: {
    getState: (): Promise<OverlayState> => ipcRenderer.invoke('overlay:get-state'),
    cmd: (c: OverlayCommand) => ipcRenderer.send('overlay:cmd', c),
    glass: (layout: GlassLayout) => ipcRenderer.send('overlay:glass', layout),
    /** macOS: show or hide the window's close/minimise/zoom buttons, so they come and go with the player's controls. */
    windowButtons: (show: boolean) => ipcRenderer.send('window:buttons', show),
    /** macOS: shape the window to the video's picture (no black bars), or with null put it back as it was. */
    fitVideo: (size: { width: number; height: number } | null) => ipcRenderer.send('window:fit-video', size),
    onKey: (cb: (key: string) => void) => {
      const fn = (_: unknown, k: string) => cb(k);
      ipcRenderer.on('overlay:key', fn);
      return () => {
        ipcRenderer.off('overlay:key', fn);
      };
    },
    onState: (cb: (s: OverlayState) => void) => {
      const fn = (_: unknown, s: OverlayState) => cb(s);
      ipcRenderer.on('overlay:state', fn);
      return () => {
        ipcRenderer.off('overlay:state', fn);
      };
    },
  },
};

export type MarqueeApi = typeof api;
// On macOS the page plays video itself (src/macPlayer.ts) and builds window.marquee from this
// with its own player in place, so the API goes out under another name there.
contextBridge.exposeInMainWorld(process.platform === 'darwin' ? 'marqueeNative' : 'marquee', api);
