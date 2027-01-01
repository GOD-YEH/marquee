import { contextBridge, ipcRenderer } from 'electron';
import type { AppCommand, DownloadPatch, DownloadsInfo, GlassLayout, Kept, LocalMedia, OverlayCommand, OverlayState, PlayRequest, PlayerEvent, Session, Settings } from './types';
import type { TrackMemory } from './tracks';
import type { UpdateState } from './types';

const api = {
  session: {
    get: (): Promise<Session | null> => ipcRenderer.invoke('session:get'),
    /** Resolves to whether it was saved (a Mac's keychain can refuse); it's used either way until Marquee quits. */
    set: (s: Session | null): Promise<boolean> => ipcRenderer.invoke('session:set', s),
  },
  /** The page has something on it: its window comes up with that. */
  drawn: () => ipcRenderer.send('window:drawn'),
  /** The Mac's menu bar: Settings, Search, Back and the places to go. */
  onCommand: (cb: (c: AppCommand) => void) => {
    const fn = (_: unknown, c: AppCommand) => cb(c);
    ipcRenderer.on('app:command', fn);
    return () => {
      ipcRenderer.off('app:command', fn);
    };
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
    /** It's likely to be played next: asks the server ahead for what that needs. */
    prepare: (req: PlayRequest) => ipcRenderer.send('player:prepare', req),
    stop: (): Promise<void> => ipcRenderer.invoke('player:stop'),
    onEvent: (cb: (e: PlayerEvent) => void) => {
      const fn = (_: unknown, e: PlayerEvent) => cb(e);
      ipcRenderer.on('player:event', fn);
      return () => {
        ipcRenderer.off('player:event', fn);
      };
    },
  },
  /** Downloads on this computer (electron/downloads.ts). The web version has none. */
  downloads: {
    /** The signed-in person's downloads, where new ones go and the space left there. */
    info: (): Promise<DownloadsInfo> => ipcRenderer.invoke('downloads:info'),
    /** Starts downloading an item (or tries a stopped one again), with the tracks chosen for it. Resolves to why it couldn't, or null. */
    start: (itemId: string, sourceId?: string, tracks?: { audioIndex?: number; subtitleIndex?: number }): Promise<string | null> =>
      ipcRenderer.invoke('downloads:start', itemId, sourceId, tracks),
    /** Keeps the next episodes of a show here from now on, or no longer. Resolves to what keeps them from coming, or null. */
    follow: (seriesId: string, on: boolean): Promise<string | null> => ipcRenderer.invoke('downloads:follow', seriesId, on),
    pause: (itemIds: string[]): Promise<void> => ipcRenderer.invoke('downloads:pause', itemIds),
    /** Goes on with those that were paused or stopped, or tries again now instead of later. */
    resume: (itemIds: string[]): Promise<void> => ipcRenderer.invoke('downloads:resume', itemIds),
    /** Removes downloads, or cancels those on their way. */
    remove: (itemIds: string[]): Promise<void> => ipcRenderer.invoke('downloads:remove', itemIds),
    /** Asks where new downloads should go. Resolves to the folder chosen, null if the dialog was closed, or an error. */
    chooseFolder: (): Promise<{ folder: string | null; error?: string }> => ipcRenderer.invoke('downloads:choose-folder'),
    /** Shows a download (or, with no id, the downloads folder) in Explorer or the Finder. Resolves to why it couldn't, or null. */
    show: (itemId?: string): Promise<string | null> => ipcRenderer.invoke('downloads:show', itemId),
    /** Sends places watched offline to the server, and fetches what didn't come. `closed`: the player has just been closed. True when a place moved. */
    sync: (closed?: boolean): Promise<boolean> => ipcRenderer.invoke('downloads:sync', closed),
    /** The in-page player (Mac): a downloaded title's files, or null. */
    local: (itemId: string): Promise<LocalMedia | null> => ipcRenderer.invoke('downloads:local', itemId),
    /** The in-page player (Mac): where a downloaded title was left, told again once the server has heard. */
    savePosition: (itemId: string, positionTicks: number, synced: boolean) => ipcRenderer.send('downloads:position', itemId, positionTicks, synced),
    /** The in-page player (Mac): the downloaded episode after this one, for Up Next offline. */
    nextEpisode: (item: unknown): Promise<any | null> => ipcRenderer.invoke('downloads:next', item),
    onChange: (cb: (info: DownloadsInfo) => void) => {
      const fn = (_: unknown, info: DownloadsInfo) => cb(info);
      ipcRenderer.on('downloads:changed', fn);
      return () => {
        ipcRenderer.off('downloads:changed', fn);
      };
    },
    /** One came further down, or was left somewhere else: twice a second while a file comes, so it's sent on its own. */
    onPatch: (cb: (patch: DownloadPatch) => void) => {
      const fn = (_: unknown, patch: DownloadPatch) => cb(patch);
      ipcRenderer.on('downloads:patch', fn);
      return () => {
        ipcRenderer.off('downloads:patch', fn);
      };
    },
  },
  /** Mac app only: its in-page player and the controls view above it (electron/macControls.ts). */
  macPlayer: {
    /** Whether the controls are drawn in their own view over real Liquid Glass (macOS 26 and later). */
    nativeControls: (): Promise<boolean> => ipcRenderer.invoke('mac-player:native'),
    active: (on: boolean) => ipcRenderer.send('mac-player:active', on),
    state: (s: OverlayState) => ipcRenderer.send('mac-player:state', s),
    /** Whether a video is playing (not paused): the screen stays on while it is. */
    playing: (on: boolean) => ipcRenderer.send('mac-player:playing', on),
    /** How much of the file the app has ready after what the player has taken (electron/readAhead.ts). */
    kept: (): Promise<Kept> => ipcRenderer.invoke('mac-player:kept'),
    setFullScreen: (on: boolean) => ipcRenderer.send('mac-player:set-fullscreen', on),
    onCommand: (cb: (c: OverlayCommand) => void) => {
      const fn = (_: unknown, c: OverlayCommand) => cb(c);
      ipcRenderer.on('mac-player:cmd', fn);
      return () => {
        ipcRenderer.off('mac-player:cmd', fn);
      };
    },
    /** Whether the window is in full screen: now, and whenever that changes. */
    onFullScreen: (cb: (on: boolean) => void) => {
      const fn = (_: unknown, on: boolean) => cb(on);
      ipcRenderer.on('mac-player:fullscreen', fn);
      void ipcRenderer.invoke('mac-player:is-fullscreen').then(cb);
      return () => {
        ipcRenderer.off('mac-player:fullscreen', fn);
      };
    },
    /** The window is on its way into full screen or out of it, and will be that large; null once the movement is over (electron/macFullScreen.ts). */
    onGoing: (cb: (to: { width: number; height: number } | null) => void) => {
      const fn = (_: unknown, to: { width: number; height: number } | null) => cb(to);
      ipcRenderer.on('mac-player:going', fn);
      return () => {
        ipcRenderer.off('mac-player:going', fn);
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
    /** macOS controls window: let clicks through to the main window while the pointer is on its top strip (electron/macControls.ts). */
    passThrough: (on: boolean) => ipcRenderer.send('overlay:pass-through', on),
    onKey: (cb: (key: string) => void) => {
      const fn = (_: unknown, k: string) => cb(k);
      ipcRenderer.on('overlay:key', fn);
      ipcRenderer.send('overlay:listening'); // to what was pressed before, too
      return () => {
        ipcRenderer.off('overlay:key', fn);
      };
    },
    /** macOS controls window: the player opened (true) or closed. The page is kept from one video to the next. */
    onActive: (cb: (on: boolean) => void) => {
      const fn = (_: unknown, on: boolean) => cb(on);
      ipcRenderer.on('overlay:active', fn);
      return () => {
        ipcRenderer.off('overlay:active', fn);
      };
    },
    /** macOS controls window: there's nothing on it any more. */
    emptied: () => ipcRenderer.send('overlay:emptied'),
    /** macOS: the window is about to go into full screen or out of it ('aside': the controls have a moment to fade), or on its way ('gone'). */
    onTurning: (cb: (how: 'aside' | 'gone') => void) => {
      const fn = (_: unknown, how: 'aside' | 'gone') => cb(how);
      ipcRenderer.on('overlay:turning', fn);
      return () => {
        ipcRenderer.off('overlay:turning', fn);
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

/** What the screens get as window.marquee. Downloads are only in the desktop app. */
export type MarqueeApi = Omit<typeof api, 'downloads'> & { downloads?: typeof api.downloads };
// On macOS the page plays video itself (src/macPlayer.ts) and builds window.marquee from this
// with its own player in place, so the API goes out under another name there.
contextBridge.exposeInMainWorld(process.platform === 'darwin' ? 'marqueeNative' : 'marquee', api);
