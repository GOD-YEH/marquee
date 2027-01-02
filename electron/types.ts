// Types shared between the Electron main process and the renderer.
import type { KeyMap } from './keys';
import type { TrackMemory } from './tracks';
import type { SkipPrefs } from './segments';
import type { Limit, Quality } from './quality';
import type { DownloadSize } from './smaller';

export interface Session {
  server: string;
  token: string;
  userId: string;
  userName: string;
  serverName?: string;
}

export interface PlayRequest {
  session: Session;
  itemId: string;
  mediaSourceId?: string;
  /** Jellyfin MediaStream.Index of the audio track, or undefined for default. */
  audioIndex?: number;
  /** Jellyfin MediaStream.Index of the subtitle track; -1 = off; undefined = default. */
  subtitleIndex?: number;
  /** Start position in ticks (1 tick = 100 ns). Omit to start from the beginning. */
  startTicks?: number;
  /** Which of audioIndex/subtitleIndex the user picked by hand; those are remembered for the rest of the show. */
  remember?: { audio?: boolean; sub?: boolean };
  /** What the screen already knows about the video, so the player opens at once and fills in the rest. */
  preview?: PlayPreview;
  /** The video's details, when the screen has all of them (src/api/jellyfin.ts, ITEM_FIELDS): they needn't be asked for again. */
  item?: any;
}

export interface PlayPreview {
  title: string;
  subtitle?: string;
  /** Length in seconds. */
  duration?: number;
}

export interface Settings {
  deviceId: string;
  mpvPath?: string;
  fullscreen: boolean;
  /** Remembered player adjustments (subtitle style etc.), for everything that's played. */
  playerPrefs?: Partial<PlayerProps>;
  /** Audio and subtitle choices per show (series id), so its other episodes play the same way, and the size and position of
      the subtitles per show or movie (keptUnder in electron/tracks.ts). */
  trackMemory?: Record<string, TrackMemory>;
  /** Where the main window was last, so it reopens in the same place and size. */
  window?: WindowState;
  /** The player keys the user changed (electron/keys.ts); actions left out keep their defaults. */
  playerKeys?: KeyMap;
  /** The in-page player (web, Mac) enlarges videos smaller than the screen with FSR (src/web/upscaler.ts). On unless turned off. */
  upscaling?: boolean;
  /** Picture mode, every player (Standard unless changed). */
  pictureMode?: PictureMode;
  /** What videos start with (electron/quality.ts); Auto unless changed. The player's own choice is for what's playing. */
  quality?: Quality;
  /** The next episode plays by itself when one ends. On unless turned off. */
  autoplayNext?: boolean;
  /** Windows' player: the volume it was left at (the in-page player keeps its own). */
  volume?: { level: number; muted: boolean };
  /** Where new downloads are saved (electron/downloads.ts); the Videos (Movies on a Mac) folder's Marquee folder unless changed. */
  downloadFolder?: string;
  /** How large new downloads may be (electron/smaller.ts); their file as it is unless changed. */
  downloadSize?: DownloadSize;
  /** What to do in each kind of segment (electron/segments.ts); a Skip button unless changed. */
  skip?: SkipPrefs;
}

// ---------- Downloads (electron/downloads.ts; docs/STANDARDS.md §11) ----------

/**
 * Where a download stands, as the Downloads page shows it.
 * - queued: waits for its turn.
 * - waiting: for a network connection. retrying: for the server, which is asked again by itself.
 * - stopped: until someone signs in again; `error` says why.
 * - paused: by the person, until they resume it.
 * - failed: `error` says why, and Try Again goes on from what's here.
 */
export type DownloadState = 'queued' | 'downloading' | 'waiting' | 'retrying' | 'stopped' | 'paused' | 'done' | 'failed';

/** A subtitle saved beside a downloaded video, for a Jellyfin stream index. */
interface SavedSubtitle {
  index: number;
  file: string;
}

/** A smaller copy that the server makes of a title's file: what it has to keep to, its sound, and the subtitles drawn into its picture. */
export interface SmallerCopy extends Limit {
  audio?: number;
  drawn?: number;
}

/**
 * A title saved on this computer. `item` is its details as they were when it was downloaded (with
 * the file's streams, which the players match tracks against offline). `positionTicks` is where it
 * was left here; `unsynced` means the server hasn't heard about that yet (watched offline).
 * A smaller copy (`copy`) has its own streams there, not those of the server's file.
 */
export interface DownloadEntry {
  itemId: string;
  server: string;
  userId: string;
  item: any;
  sourceId: string;
  copy?: SmallerCopy;
  /** Came by itself, as one of a show's next episodes (electron/following.ts), and goes once it's watched. */
  auto?: boolean;
  /** The folder holding the video and what came with it. */
  folder: string;
  file: string;
  state: DownloadState;
  bytes: number;
  total: number;
  error?: string;
  /** What tells the server's file apart (electron/fileFetch.ts), to go on with the same one after a break. */
  stamp?: string;
  /** Finished, but its drive isn't connected now. */
  away?: boolean;
  /** Its intro, credits and so on as the server marked them, for Skip without a connection. Missing until it has been asked. */
  segments?: { Type: string; StartTicks: number; EndTicks: number }[];
  subtitles: SavedSubtitle[];
  /** The artwork's file name in the folder, once saved. */
  art?: string;
  positionTicks: number;
  played: boolean;
  unsynced: boolean;
  /** When positionTicks was last set here (ms since 1970), to compare with the server's. */
  positionAt: number;
  addedAt: number;
}

export type DownloadPlace = Pick<DownloadEntry, 'positionTicks' | 'played' | 'unsynced' | 'positionAt'>;

/** How far a download is, or where it was left: it changes too often to send the whole list each time. */
export interface DownloadPatch {
  itemId: string;
  change: Partial<DownloadEntry>;
  perSecond: number;
}

/** The signed-in person's downloads and where they go. */
export interface DownloadsInfo {
  entries: DownloadEntry[];
  /** Bytes a second of the one coming down, or 0 while that can't be told. */
  perSecond: number;
  /** Where new downloads are saved. */
  folder: string;
  /** Free space where new downloads go, in bytes. */
  freeBytes: number;
  /** The shows whose next episodes come by themselves. `why`: what keeps them from it. */
  following: { seriesId: string; why?: string }[];
}

/** A show whose next episodes a person wants here (electron/following.ts). `skip`: those they've removed, which don't come back. */
export interface Follow {
  userId: string;
  seriesId: string;
  skip: string[];
}

/** A downloaded title ready to play: its saved details and addresses the in-page player can load. */
export interface LocalMedia {
  entry: DownloadEntry;
  /** The video, served by the app (marquee-media://). */
  url: string;
  /** The video's path on disk (mpv opens it directly). */
  path: string;
  subtitles: { index: number; url: string; path: string; format: string }[];
}

/** What the Mac app has read ahead of a file that its player hasn't taken yet (electron/readAhead.ts). */
export interface Kept {
  bytes: number;
  /** The rest of it can't be had from the server any more. */
  over: boolean;
}

/**
 * Picture mode, the same maths in every player (docs/STANDARDS.md, "Picture modes"):
 * - standard: the video as it was made.
 * - vivid: colour stretched about 1.4 times in linear light, up to the edge of what the screen can
 *   show, like Infuse on a wide-colour screen.
 * - cinema: film and TV mastering's 2.4 gamma instead of about 2.2, so midtones and shadows are
 *   deeper, like a TV's movie mode. Black and white stay where they are.
 * HDR video is always shown as it is.
 */
export type PictureMode = 'standard' | 'vivid' | 'cinema';
export const PICTURE_MODES: PictureMode[] = ['standard', 'vivid', 'cinema'];

export interface PictureModeState {
  mode: PictureMode;
  /** Why the mode can't be applied to this video, if it can't. */
  blocked?: 'hdr' | 'unavailable';
}

export interface WindowState {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized?: boolean;
}

/** mpv properties the player's settings panel can change, with their defaults. */
export const PLAYER_DEFAULTS = {
  'sub-scale': 1,
  'sub-pos': 100,
  'sub-delay': 0,
  'sub-color': '#FFFFFFFF',
  'sub-border-style': 'outline-and-shadow',
  'sub-bold': false,
  'sub-italic': false,
  'sub-font': 'Segoe UI Semibold',
  'sub-border-size': 2.5,
  'sub-shadow-offset': 1,
  /** 'scale' keeps styled (ASS) subs as authored but scales them; 'force' applies our style to them too. */
  'sub-ass-override': 'scale',
  'audio-delay': 0,
  speed: 1,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  gamma: 0,
  'video-aspect-override': '-1',
  'video-zoom': 0,
  deband: false,
  deinterlace: false,
  /** 1 = zoom to fill the screen (crops), 0 = fit. */
  panscan: 0,
};
export type PlayerProps = { -readonly [K in keyof typeof PLAYER_DEFAULTS]: (typeof PLAYER_DEFAULTS)[K] extends boolean ? boolean : (typeof PLAYER_DEFAULTS)[K] extends number ? number : string };
export type PlayerProp = keyof PlayerProps;
/** Adjustments that are remembered for everything. Sync tweaks (delays) and per-video picture fixes are not, and the size and
    position of subtitles are kept with the movie or show (SubLook in electron/tracks.ts). */
export const REMEMBERED_PROPS: PlayerProp[] = [
  'sub-color',
  'sub-border-style',
  'sub-bold',
  'sub-italic',
  'sub-font',
  'sub-border-size',
  'sub-shadow-offset',
  'sub-ass-override',
  'deband',
];

/** What the Mac's menu bar can ask the page to do (electron/main.ts, src/App.tsx). */
export type AppCommand = 'settings' | 'search' | 'home' | 'favorites' | 'downloads' | 'back' | 'reload';

export type PlayerEvent =
  | { type: 'started'; itemId: string; title: string }
  | { type: 'ended' }
  /** `at`: the video this ended, and where, so it can be tried again from there. */
  | { type: 'error'; message: string; at?: { itemId: string; positionTicks: number } };

export interface TrackInfo {
  id: number;
  type: 'audio' | 'sub' | 'video';
  title?: string;
  lang?: string;
  codec?: string;
  /** What the codec's name leaves out: "DTS-HD MA", "Dolby TrueHD + Dolby Atmos". */
  profile?: string;
  channels?: number;
  external?: boolean;
  selected?: boolean;
  forced?: boolean;
  /** For people who can't hear it: the sounds are written down too. */
  sdh?: boolean;
  /** For external tracks: the URL/file mpv loaded it from. */
  src?: string;
}

export interface QualityState {
  chosen: Quality;
  /** What the server keeps to now; undefined while it sends the file as it is. */
  now?: Limit;
  /** The smaller ones there are for this file. */
  limits: Limit[];
  /** The file as it is: "4K HEVC · 52 Mbps". */
  file: string;
}

export interface UpscalingState {
  on: boolean;
  /** While it's enlarging: the video's size and the size it's drawn at, in device pixels. */
  active?: { from: [number, number]; to: [number, number] };
  /** Why it's on but can't be used for this video. */
  blocked?: 'hdr' | 'unavailable';
}

export interface OverlayState {
  loading: boolean;
  /** From Play until the video's first picture. It's black meanwhile (src/overlay/Curtain.tsx). */
  opening?: boolean;
  /** macOS: the window is about to take the picture's shape, or on its way there. The bar stands on its lower edge, so it waits. */
  settling?: boolean;
  title: string;
  subtitle?: string;
  /** It's an episode of a show: what's set for its subtitles goes for the whole show. */
  ofShow?: boolean;
  position: number;
  duration: number;
  /** Seconds of media buffered ahead (end time), for the scrubber's buffer bar. */
  bufferedTo?: number;
  paused: boolean;
  buffering: boolean;
  volume: number;
  muted: boolean;
  fullscreen: boolean;
  /** Windows: how mpv's window stands. It has no title bar, so the controls do what one is for. An older mpv of the
      person's own keeps its title bar, and then this isn't there. */
  window?: PlayerWindow;
  /** Windows: the mouse goes through the controls' window wherever nothing is drawn on it, so there has to be something everywhere. */
  veil?: boolean;
  tracks: TrackInfo[];
  /** Where chapters start, in seconds, and what they're called (in the same order; empty when unnamed). */
  chapters: number[];
  chapterNames?: string[];
  /** True when mpv can blur the video behind the controls (real frosted glass). */
  glass?: boolean;
  /** True when there's a next episode to play. */
  hasNext?: boolean;
  props: PlayerProps;
  /** Skip (Intro, Recap, Credits…) or Up Next, shown over the video (electron/segments.ts). */
  prompt?:
    | { kind: 'skip'; label: string }
    /** `auto`: it plays by itself when this one ends, unless told to stay (the `stay` command). */
    | { kind: 'next'; title: string; code: string; image?: string; auto: boolean };
  /** A short note the overlay shows once, such as "Skipped Intro"; a new id shows it again. */
  notice?: { text: string; id: number };
  /** What the player is waiting for, when it's more than loading ("Reconnecting…"). */
  status?: string;
  /** Thumbnails for previews while scrubbing, when the server has made them. */
  trickplay?: TrickplayView;
  /** The video's own file, for the controls to make those pictures of when it hasn't (src/overlay/stills.ts). */
  file?: string;
  /** Settings this player can't change (the web player has no deband, for example); the settings sheet hides them. */
  unsupported?: PlayerProp[];
  /** Loudest volume the player allows, in percent (mpv 130, browsers 100). */
  maxVolume?: number;
  /** The lines of the statistics box. Undefined = hidden. */
  stats?: string[];
  /** Upscaling, for players that have it (the in-page player); undefined hides the setting. */
  upscaling?: UpscalingState;
  /** Picture mode, for players that can apply it; undefined hides the setting. */
  pictureMode?: PictureModeState;
  /** Undefined hides the setting: a download, or a file there's nothing smaller than. */
  quality?: QualityState;
}

/** Where updating Marquee stands (see electron/updater.ts). */
export type UpdateState =
  | { status: 'off' } // development builds: no updates
  | { status: 'idle' } // not checked yet
  | { status: 'checking' }
  | { status: 'latest'; checkedAt: number }
  | { status: 'downloading'; version: string; percent: number }
  /** Downloaded: installs when Marquee quits, or now with "Restart to update". */
  | { status: 'ready'; version: string }
  /** Portable version: a newer version to download from `url`. */
  | { status: 'available'; version: string; url: string }
  | { status: 'error'; message: string };

/** Jellyfin trickplay: thumbnails taken every `interval` ms, packed into sheets of cols × rows. */
export interface TrickplayView {
  /** Address of one sheet; `{sheet}` is replaced by the sheet number. */
  url: string;
  /** Size of one thumbnail in pixels. */
  width: number;
  height: number;
  cols: number;
  rows: number;
  count: number;
  interval: number;
}

/** A control's rounded rectangle in overlay CSS pixels, with its current opacity. */
export interface GlassRect {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  a: number;
  /** A panel of text (data-glass="panel"): on the Mac it gets darker, frosted glass instead of clear, so text stays readable. */
  panel?: boolean;
}

export interface GlassLayout {
  dpr: number;
  rects: GlassRect[];
  /** The page's size then (CSS pixels): its window may have another by now. */
  wide: number;
  high: number;
}

/** Windows: how the player's window stands on the screen. */
export interface PlayerWindow {
  maximized: boolean;
  /** Windows keeps an edge around it to size it by, on every side but the top. Before Windows 11 there's none. */
  edged: boolean;
  /** Its corners are round. They aren't when it's maximized, or beside another window. */
  round: boolean;
}

/** What a window is taken hold of by: the title bar it would have, or an edge or a corner, by its point of the compass. */
export type Grip = 'bar' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

export type OverlayCommand =
  /** `mediaKey`: from the keyboard's Play key, which Windows hands to mpv as well. */
  | { type: 'toggle-pause'; mediaKey?: boolean }
  | { type: 'seek'; to: number }
  | { type: 'seek-rel'; by: number }
  | { type: 'chapter'; by: 1 | -1 }
  /** Raise subtitles by this % of the window height (so they clear the visible controls), and keep the ones at the top
      of the picture `top` % below the window's, under the title. mpv only moves the ones at the bottom. */
  | { type: 'sub-lift'; pct: number; top?: number }
  /** Mac app: the shade behind the title shows, or it doesn't. It's drawn in the page under the controls' window. */
  | { type: 'shade'; on: boolean }
  /** Take the subtitles off the picture for a moment: the timeline's preview shows another one over them. */
  | { type: 'sub-hide'; on: boolean }
  | { type: 'volume'; value: number }
  | { type: 'volume-rel'; by: number }
  | { type: 'toggle-mute' }
  | { type: 'aid'; id: number | 'no' }
  | { type: 'sid'; id: number | 'no' }
  | { type: 'cycle'; prop: 'audio' | 'sub' }
  | { type: 'fullscreen' }
  /** Windows: what the buttons and the menu of a title bar do. `front`: mpv's window gets the keyboard, for Windows' own keys. */
  | { type: 'window'; to: 'minimize' | 'maximize' | 'front' }
  | { type: 'window'; to: 'menu'; byKey?: boolean }
  /** Windows: the mouse has hold of the window, its button still down. From there Windows moves or sizes it. */
  | { type: 'grab'; by: Grip }
  | { type: 'skip' }
  | { type: 'next' }
  /** Hides Up Next, and the next episode doesn't play by itself after this one. */
  | { type: 'stay' }
  | { type: 'set'; prop: PlayerProp; value: number | string | boolean }
  | { type: 'reset'; props: PlayerProp[] }
  | { type: 'stats' }
  | { type: 'upscaling'; on: boolean }
  | { type: 'picture-mode'; mode: PictureMode }
  | { type: 'quality'; quality: Quality }
  | { type: 'stop' };
