// The web app's player engine: the browser counterpart of electron/playback.ts.
//
// It asks Jellyfin how this browser should play the video (PlaybackInfo with a
// device profile built from what the browser says it can decode), then either
// plays the file directly in a <video> element or plays the server's HLS
// transcode through hls.js (Safari's own HLS where hls.js can't run). It keeps
// an OverlayState in the same shape the desktop player sends, and takes the
// same OverlayCommands, so the player controls (src/overlay) are reused as is.
//
// Like the desktop player it reports progress to Jellyfin (start, every 10 s,
// pause, seek, track changes, stop), offers Skip Intro and Up Next, remembers
// audio and subtitle choices per show, and shows scrubbing thumbnails.
//
// When the connection drops it tries the same stream again where it stopped, for a couple of
// minutes; only a file the browser can't decode is handed to the server to convert.
//
// Differences a browser forces:
// - A browser plays the first sound track it can decode and offers no way to
//   choose another, so for any other the server repackages the file. The Mac app
//   and Safari do let the page choose, at once and without the server.
// - What it can't decode it leaves out without an error (sound that's silent, a
//   picture that's black), so that is looked for here.
// - Turning on a picture-based subtitle (PGS, VobSub) restarts the stream at the
//   same moment, because the server has to burn it in. Text subtitles switch
//   instantly.
// - A browser shows no subtitles that are inside a file. Text ones are read out
//   of it here, or come from the server (subtitles.ts), and the page draws them
//   (see Subtitles in PlayerHost.tsx), so size, colour, outline, position and
//   delay all work, and they lift above the controls like on desktop.
// - Volume tops out at 100%, and a few mpv-only settings are hidden.
import { authHeader } from '../api/jellyfin';
import { Early } from '../../electron/early';
import { answers, fetchJson, isUnreachable, unreachable } from '../../electron/http';
import { PLAYER_DEFAULTS, REMEMBERED_PROPS } from '../../electron/types';
import type { Kept, LocalMedia, OverlayCommand, OverlayState, PictureMode, PictureModeState, PlayRequest, PlayerEvent, PlayerProp, PlayerProps, Session, UpscalingState } from '../../electron/types';
// HDR video: a canvas can only show it in standard range, so it isn't upscaled or given a picture mode.
import { fileLine, pictureLine, pictureModeLine, soundLine, trackNotice } from '../../electron/names';
import {
  blankState as sharedBlankState, chapterAt, chapterFrom, chaptersOf, fileForStills, following, followsOn, isHdr, knows, nearNext, NEXT_AGAIN_MS, noteOf, QUIET_MS, RECONNECTING, REPORT_MS,
  ReportQueue, RETRY_MS, shapeOf, STALL_MS, Superseded, TICKS, titles, trickplayFor,
} from '../../electron/playerInfo';
import {
  audioChoice, firstTracks, inLook, isImageSub, keptUnder, placeInFile, propsFor, sourceTracks, standIn, subChoice, trackAfter, type StreamInfo, type TrackChoice,
  type TrackMemory,
} from '../../electron/tracks';
import { isOver, saidIn, saidUntil } from '../../electron/said';
import { bitrateOf, comingDown, convertedTo, NOT_CONVERTED, QualityKeeper, within, type Limit, type Quality } from '../../electron/quality';
import { inCopy } from '../../electron/smaller';
import { keyFrames, NEAR, quickly, readStart } from '../keyframes';
import { indexAt, partsOf } from '../parts';
import { Subtitles, STYLED, type AssTrack, type Wanted } from './subtitles';
import { findSegments, segmentAt, segmentKey, skipLabel, skippedLabel, type Segment, type SkipPrefs } from '../../electron/segments';
import { OwnSound, ownCodecs, ownsSound } from './sound/own';
import { Upscaler, type UpscaleStatus, type UpscaleView } from './upscaler';

/** mpv settings a browser can't do; the settings sheet hides them. */
const UNSUPPORTED: PlayerProp[] = ['audio-delay', 'deband', 'deinterlace', 'gamma', 'video-aspect-override'];

/** What plays a video the server converts. Few need it, so it isn't there from the start (src/web/start.ts has more). */
const hlsPart = () =>
  import('hls.js/light').catch(() => {
    throw new Error('A part of Marquee didn’t load. Reload the page to try again.');
  });

/** The controls' state before a video has loaded, with what a browser can't do. */
const blankState = () => sharedBlankState({ unsupported: UNSUPPORTED, maxVolume: 100 });

/** Ceiling for what the server may send, in bits per second. High enough that it never limits a home network. */
const MAX_BITRATE = 120_000_000;
/** The video is open and could begin: the file's index may take this much longer to say where that's quickest. */
const KEYS_MS = 500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Attachments that are fonts, by codec, MIME type or file name (MKVs label them inconsistently). */
const isFontAttachment = (a: any) => /ttf|otf|woff|truetype|opentype|font/i.test(`${a?.Codec} ${a?.MimeType} ${a?.FileName}`);

/** The system's media keys and lock-screen controls the player answers. */
const MEDIA_ACTIONS: MediaSessionAction[] = ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'nexttrack', 'stop'];

/** The `audioIndex` of a download that plays without sound: this player can't decode it, and there's no server to convert it. */
const NO_SOUND = -1;

/** A video element whose sound tracks the page can choose among: in the Mac app (electron/main.ts asks for it) and Safari. */
type Video = HTMLVideoElement & { audioTracks?: ArrayLike<{ enabled: boolean; language: string }> };
const PICKS_SOUND = 'audioTracks' in HTMLMediaElement.prototype;

type Method = 'DirectPlay' | 'Transcode';

interface Current {
  req: PlayRequest;
  item: any;
  source: any;
  playSessionId?: string;
  method: Method;
  audioIndex?: number;
  subtitleIndex?: number;
  /** Intros, recaps, credits… from the server, and what Settings says to do in each (electron/segments.ts). */
  segments: Segment[];
  skip: SkipPrefs;
  /** Segments already skipped by themselves, so going back into one shows its button instead. */
  skipped: Set<string>;
  next?: any;
  /** The user closed Up Next: this video ends without playing the next one. */
  stay?: boolean;
  /** When the next one was made ready (performance.now()). */
  looked?: number;
  started: boolean;
  /** Where the stream being opened starts, in seconds. Seeking while it opens moves it. */
  at: number;
  /** Direct play failed once already; the server converts from now on. */
  forceTranscode: boolean;
  /** What the server keeps to for it: the quality that was chosen, or what Auto has come down to. Undefined for the file as it is. */
  limit?: Limit;
  /** The server can't make this one smaller. */
  whole?: boolean;
  /** The tracks and the quality that have played, and whether converted: gone back to when newly chosen ones can't be. */
  plays?: { audio?: number; sub?: number; converted: boolean; limit?: Limit; picked?: Quality };
  /** Tracks that were chosen and couldn't be had: the keys that step through them go on from there. */
  tried?: { audio?: number; sub?: number };
  /** The file has played here as it is: other tracks don't have to be converted because the last ones were. */
  playsAsIs?: boolean;
  /** The file's sound tracks can't be told apart here, so the server has to send a chosen one. */
  mixedUp?: boolean;
  /** Its sound couldn't be decoded here, so that's for the server. */
  notOwn?: boolean;
  /** How fast the pieces of a converted stream come, in bits a second. */
  pieces?: number;
  /** Whether the playing stream has a subtitle burned into the picture. */
  burnedIn: boolean;
  /** The downloaded copy on this computer (Mac app), played instead of the server's. */
  local?: LocalMedia;
  /** Whether the downloaded file is what's playing (not the server's stream). */
  playingLocal?: boolean;
  /** What the server says of it with no tracks chosen, asked for beside its details. */
  plain?: Promise<any>;
  /** The server doesn't let the page read the video's pictures. */
  unread?: boolean;
  keys?: Keys;
  /** After a skip back: the subtitles that say what's said, and up to where they show, in seconds (electron/said.ts). */
  said?: { index: number; until: number };
}
/** When the key frames are of one of a title's files, in seconds. `found`: it's being looked for. */
interface Keys {
  of: string;
  times?: number[];
  found?: Promise<void>;
}
/** What the server is asked about. */
type Asked = Pick<Current, 'req' | 'source' | 'audioIndex' | 'subtitleIndex' | 'limit' | 'forceTranscode' | 'notOwn'>;
const plainly = (req: PlayRequest): Asked => ({ req, source: undefined, forceTranscode: false });
/** Whose title it is. */
const titleOf = (req: PlayRequest) => `${req.session.userId} ${req.itemId}`;
/** The file that's to be played, as the server has it now, or its first one. */
const sourceOf = (c: Asked, info: any) => {
  const sources: any[] = info?.MediaSources || [];
  return sources.find((m) => m.Id === (c.req.mediaSourceId ?? c.source?.Id)) || sources[0];
};

interface EngineOptions {
  /**
   * The app adds the sign-in header to the page's own requests to the server (the Mac app does,
   * from its main process), so video, thumbnail and font addresses carry no token.
   */
  signsRequests?: boolean;
  /**
   * The app reads the file ahead of this player, which keeps little by itself (the Mac app: electron/readAhead.ts).
   * `address` is where it's to be had, given its path on the server and how many bits a second of it takes. `soon`:
   * for a look at one that isn't playing yet. `kept`: how much is ready there after what the player has.
   */
  readAhead?: { address: (path: string, bits: number, soon?: boolean) => string; kept: () => Promise<Kept> };
  deviceId: () => string;
  /** Whether a video opens in full screen. */
  fullscreen: () => boolean;
  /** Puts the app's window in full screen, or takes it out, and has setFullscreen called once it's there. Without it the page itself goes, as in a browser. */
  setFullScreen?: (on: boolean) => void;
  prefs: () => Partial<PlayerProps>;
  savePref: (prop: PlayerProp, value: unknown) => void;
  /** What was chosen before in a show or a movie (keptUnder), and saving it. */
  trackMemory: (id: string) => TrackMemory | undefined;
  rememberTracks: (id: string, patch: TrackChoice) => void;
  volume: () => { volume: number; muted: boolean };
  saveVolume: (v: { volume: number; muted: boolean }) => void;
  /** The playing picture's size once known, and null when the player closes (the Mac app fits its window to it). */
  videoSize?: (size: { width: number; height: number } | null) => void;
  /** Whether to upscale videos smaller than the screen (default on), and saving the choice. */
  upscaling?: () => boolean;
  saveUpscaling?: (on: boolean) => void;
  /** Picture mode (Standard unless changed), and saving the choice. */
  pictureMode?: () => PictureMode;
  /** What videos start with (electron/quality.ts). */
  quality?: () => Quality;
  savePictureMode?: (mode: PictureMode) => void;
  /** What to do in intros, credits and the rest (Settings > Skipping). */
  skipPrefs?: () => SkipPrefs;
  /** Whether the next episode plays by itself at the end of this one (default on). */
  autoplayNext?: () => boolean;
  /** Mac app: keeps the screen on while a video plays. In a browser the page asks for that itself. */
  playing?: (on: boolean) => void;
  /** Mac app: the downloaded copy of an item, if there is one (electron/downloads.ts). */
  local?: (itemId: string) => Promise<LocalMedia | null>;
  /** Mac app: where a downloaded title was left, and whether the server heard. */
  savePosition?: (itemId: string, positionTicks: number, synced: boolean) => void;
  /** Mac app: the downloaded episode after this one, for Up Next without a connection. */
  nextDownloaded?: (item: any) => Promise<any | null>;
}

type HlsLike = { destroy(): void; recoverMediaError(): void; startLoad(at?: number): void };

export class WebPlayer {
  active = false;
  /** How far subtitles are lifted to clear the controls, in % of the player's height. */
  subLift = 0;
  /** And how far from its top the ones up there are, to clear the title. */
  subTop = 0;
  /** Mac app: whether the shade behind the title shows (.wp-top). */
  private shade = false;

  private state: OverlayState = blankState();
  private cur?: Current;
  private video?: HTMLVideoElement;
  private host?: HTMLElement;
  private hls?: HlsLike;
  /** The file's sound is decoded here (web/sound). */
  private own?: OwnSound;
  private waiters: ((v: HTMLVideoElement) => void)[] = [];
  private stateListeners = new Set<(s: OverlayState) => void>();
  private eventListeners = new Set<(e: PlayerEvent) => void>();
  private activeListeners = new Set<(on: boolean) => void>();
  private stateTimer?: number;
  private progressTimer?: number;
  private seekTimer?: number;
  private statsTimer?: number;
  private lastPositionPush = 0;
  private canvas?: HTMLCanvasElement;
  /** Holds the last picture while its stream is replaced or the player closes (holdPicture). */
  private stillCanvas?: HTMLCanvasElement;
  private upscaler?: Upscaler;
  private upscaleStatus: UpscaleStatus = null;
  /** Why the playing video can't be drawn on the canvas (upscaled or given a picture mode), if it can't. */
  private canvasBlocked?: UpscalingState['blocked'];
  /** Servers that don't let the page read their videos' pictures (CORS), which upscaling needs. */
  private closedServers = new Set<string>();
  /** Counts plays and stops: a play() that finds a newer number has been closed or overtaken. */
  private playSeq = 0;
  /** Bumped on every load and stop, so an older load that finishes late is ignored. */
  private loadSeq = 0;
  private reports = new ReportQueue();
  /** After a dropped connection: the tries so far, the wait for the next one, and where it carries on. */
  private retries = 0;
  private retryTimer?: number;
  private retryAt = 0;
  private retryAfresh = false;
  /** How much more of the video the app has than this player, in seconds. */
  private kept = 0;
  private stallTimer?: number;
  private quality = new QualityKeeper(() => this.opts.quality?.());
  /** For Auto: how much was played and loaded a second ago. */
  private keepTimer?: number;
  private before?: { now: number; played: number; loaded: number; waited: boolean };
  /** When the browser last had to start decoding afresh (HLS), so it isn't tried over and over. */
  private decodedAfresh = -Infinity;
  private wake?: WakeLockSentinel;
  private subtitleListeners = new Set<() => void>();
  private subtitles = this.newSubtitles();
  /** What was asked of the server for a video that's likely to be played next, and its subtitles (prepare). */
  private early = new Early();
  private soon?: { of: string; subtitles: Subtitles; keys?: Keys };
  /** The key frames are being looked for. */
  private reading = new AbortController();

  constructor(private opts: EngineOptions) {
    // Closing the tab mid-video still saves where you were.
    window.addEventListener('pagehide', () => {
      if (this.cur?.started) void this.send(this.cur, '/Sessions/Playing/Stopped', this.progressBody(), true);
    });
    window.addEventListener('online', () => this.retryNow());
    // A browser lets the screen sleep again when the tab is hidden, and doesn't undo that by itself.
    document.addEventListener('visibilitychange', () => this.keepAwake());
  }

  // ---------- Subscriptions (bridge and host) ----------

  getState(): OverlayState {
    return { ...this.state };
  }
  onState(cb: (s: OverlayState) => void) {
    this.stateListeners.add(cb);
    return () => void this.stateListeners.delete(cb);
  }
  onEvent(cb: (e: PlayerEvent) => void) {
    this.eventListeners.add(cb);
    return () => void this.eventListeners.delete(cb);
  }
  onActive(cb: (on: boolean) => void) {
    this.activeListeners.add(cb);
    return () => void this.activeListeners.delete(cb);
  }
  /** Called when the chosen subtitle, or how far subtitles are lifted, changes. */
  onSubtitles(cb: () => void) {
    this.subtitleListeners.add(cb);
    return () => void this.subtitleListeners.delete(cb);
  }
  private subtitlesChanged() {
    for (const cb of this.subtitleListeners) cb();
  }
  /** The text subtitles of the chosen track (none when it's off, burned in, or drawn by libass). */
  get cues() {
    return this.subtitles.cues;
  }
  /** The chosen track when it's a styled one, for libass to draw. */
  get ass() {
    return this.subtitles.ass;
  }
  /** The video element isn't where the video is yet: its stream is being opened. */
  get finding() {
    return !!this.state.loading;
  }
  /** Nothing here can draw what a styled track says: its words, in the page's own fonts. */
  plainSubtitles(track: AssTrack) {
    if (this.subtitles.plain(track) && !this.cur?.said) this.notice(`Plain subtitles: this ${this.where()} has no font for the styled ones`);
  }
  private emit(e: PlayerEvent) {
    for (const cb of this.eventListeners) cb(e);
  }
  private setActive(on: boolean) {
    if (this.active === on) return;
    this.active = on;
    for (const cb of this.activeListeners) cb(on);
  }

  /** Push state to the controls. Position updates are throttled; everything else is immediate. */
  private pushState(patch: Partial<OverlayState>, immediate = true) {
    Object.assign(this.state, patch);
    const send = () => {
      const snap = { ...this.state };
      for (const cb of this.stateListeners) cb(snap);
    };
    if (immediate) {
      window.clearTimeout(this.stateTimer);
      this.stateTimer = undefined;
      send();
    } else if (!this.stateTimer) {
      this.stateTimer = window.setTimeout(() => {
        this.stateTimer = undefined;
        send();
      }, 150);
    }
  }

  /** The host component hands over its <video> once the player is on screen. */
  attach(host: HTMLElement, video: HTMLVideoElement, canvas?: HTMLCanvasElement, still?: HTMLCanvasElement) {
    this.host = host;
    this.video = video;
    this.canvas = canvas;
    this.stillCanvas = still;
    host.toggleAttribute('data-shade', this.shade);
    this.wireVideo(video);
    this.applyPictureProps();
    for (const w of this.waiters.splice(0)) w(video);
  }

  detach(video: HTMLVideoElement) {
    if (this.video === video) {
      this.disposeUpscaler();
      // The canvas goes with the player: give its GPU memory back now rather than when it's collected.
      this.canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      this.video = undefined;
      this.host = undefined;
      this.canvas = undefined;
      this.stillCanvas = undefined;
    }
  }

  private videoReady(): Promise<HTMLVideoElement> {
    return this.video ? Promise.resolve(this.video) : new Promise((r) => this.waiters.push(r));
  }

  // ---------- Jellyfin HTTP ----------

  private async api(s: Session, path: string, init: RequestInit = {}): Promise<any> {
    return fetchJson(s.server + path, { ...init, headers: { Authorization: authHeader(s.token), 'Content-Type': 'application/json', ...(init.headers || {}) } });
  }

  /** Sends a report for the video open now, after the ones before it. Resolves once it's sent (or couldn't be). */
  private report(path: string, body: Record<string, unknown>): Promise<void> {
    const c = this.cur;
    if (!c) return Promise.resolve();
    this.keepPlace(c, body, false);
    return this.reports.add(() => this.send(c, path, body), body.EventName === 'TimeUpdate');
  }

  private send(c: Current, path: string, body: Record<string, unknown>, keepalive = false): Promise<void> {
    return this.api(c.req.session, path, { method: 'POST', body: JSON.stringify(body), keepalive, signal: AbortSignal.timeout(REPORT_MS) }).then(
      () => this.keepPlace(c, body, true),
      () => undefined,
    );
  }

  /**
   * A downloaded title remembers where it was left at once, however long the server takes to answer,
   * and then that it has heard (it's sent later if not).
   */
  private keepPlace(c: Current, body: Record<string, unknown>, synced: boolean) {
    if (c.local && typeof body.PositionTicks === 'number') this.opts.savePosition?.(c.item.Id, body.PositionTicks, synced);
  }

  private progressBody(extra: Record<string, unknown> = {}) {
    const c = this.cur!;
    return {
      ItemId: c.item.Id,
      MediaSourceId: c.source.Id,
      PlaySessionId: c.playSessionId,
      PositionTicks: Math.round(this.state.position * TICKS),
      IsPaused: this.state.paused,
      IsMuted: this.state.muted,
      VolumeLevel: Math.round(this.state.volume),
      CanSeek: true,
      PlayMethod: c.method,
      AudioStreamIndex: c.audioIndex === NO_SOUND ? undefined : c.audioIndex,
      SubtitleStreamIndex: c.subtitleIndex ?? -1,
      ...extra,
    };
  }

  // ---------- Playing ----------

  /** Throws Superseded once this play() has been closed or overtaken; asked after everything it waits for. */
  private still(seq: number) {
    if (seq !== this.playSeq) throw new Superseded();
  }

  /** The last video stops, and the player shows what the screen already knew about this one. Returns what was made ready of it. */
  private open(req: PlayRequest) {
    // The server hears about the last one in the background; this one doesn't wait for its answer.
    void this.reportStopped();
    this.loadSeq++;
    this.endRetries();
    this.cur = undefined;
    this.reading.abort();
    this.reading = new AbortController();
    this.subtitles.close();
    if (this.soon?.of === titleOf(req)) this.subtitles = this.soon.subtitles;
    else this.soon?.subtitles.close();
    const ready = this.soon?.of === titleOf(req) ? this.soon : undefined;
    this.soon = undefined;
    const p = req.preview;
    if (this.video) this.teardownStream(this.video);
    const vol = this.opts.volume();
    // The speed and the quality someone picked stay for the episodes that follow, until they close the player.
    const speed = this.active ? this.state.props.speed : PLAYER_DEFAULTS.speed;
    if (!this.active) this.quality.picked = undefined;
    this.state = {
      ...blankState(),
      volume: vol.volume,
      muted: vol.muted,
      props: { ...this.propsOf(req.item), speed },
      title: p?.title ?? '',
      subtitle: p?.subtitle,
      position: (req.startTicks ?? 0) / TICKS,
      duration: p?.duration ?? 0,
      fullscreen: this.state.fullscreen,
    };
    this.setActive(true);
    this.pushState({});
    return ready;
  }

  async play(req: PlayRequest): Promise<void> {
    const seq = ++this.playSeq;
    // A browser only allows fullscreen straight after a click, so ask before any waiting.
    if (this.opts.fullscreen() && !this.state.fullscreen && !document.fullscreenElement) this.enterFullscreenSoon();
    const ready = this.open(req);
    const s = req.session;
    // A downloaded title plays from this computer, with or without the server.
    let local = (await this.opts.local?.(req.itemId).catch(() => null)) ?? undefined;
    const ofCopy = local && inCopy(local.entry, req);
    // Tracks picked by hand that a smaller copy doesn't have come from the server, if it answers.
    if (local && !ofCopy && (await this.getItem(s, req.itemId).catch(() => undefined))) local = undefined;
    this.still(seq);
    if (local) req = ofCopy ?? inCopy(local.entry, { ...req, remember: undefined })!;
    // Beside the details, unless they're here: what the server says of most videos doesn't depend on them.
    const plain = local || knows(req) || this.early.has(titleOf(req)) ? undefined : this.askServer(plainly(req));
    plain?.catch(() => undefined);
    const item = local ? local.entry.item : knows(req) ? req.item : await this.early.take(titleOf(req), () => this.getItem(s, req.itemId));
    this.still(seq);
    // (It may have been moved while the details were on their way.)
    const c = (this.cur = { ...this.choose(req, item, local), at: this.state.position, plain, keys: ready?.keys });
    // The window takes the picture's shape while it opens, not once it plays with the controls already up.
    const shape = shapeOf(c.source);
    if (shape) this.opts.videoSize?.(shape);

    this.pushState({
      ...titles(item),
      props: { ...this.propsOf(item), speed: this.state.props.speed },
      duration: (item.RunTimeTicks ?? 0) / TICKS,
      ...chaptersOf(item),
    });
    if (local) void this.freshen(c, local);
    this.loadExtras(c);
    // They're looked for while the stream opens, so the first ones are there with the picture.
    this.subtitles.at(c.at);
    this.showSubtitles(c);

    await this.load(c, c.at);
    this.still(seq);

    c.started = true;
    // Tracks picked by hand on the detail page become the show's choice.
    if (req.remember) this.rememberTracks(c, req.remember);
    void this.report('/Sessions/Playing', this.progressBody());
    window.clearInterval(this.progressTimer);
    this.progressTimer = window.setInterval(() => {
      if (this.cur?.started) this.report('/Sessions/Playing/Progress', this.progressBody({ EventName: 'TimeUpdate' }));
    }, 10_000);
    window.clearInterval(this.keepTimer);
    this.keepTimer = window.setInterval(() => {
      void this.measure().then(() => this.keepUp());
      this.lookAhead(c);
    }, 1000);
    this.setMediaSession(c);
    this.emit({ type: 'started', itemId: item.Id, title: titles(item).title });
  }

  /**
   * Has what a video needs from the server here before it's played: the pointer rests on Play, or the
   * episode before it is about to end. play() finds it then.
   */
  async prepare(req: PlayRequest): Promise<void> {
    const seq = this.playSeq;
    try {
      if (await this.opts.local?.(req.itemId)) return;
      const c = this.choose(req, knows(req) ? req.item : await this.early.get(titleOf(req), () => this.getItem(req.session, req.itemId)));
      if (seq !== this.playSeq) return; // it's being played already, or something else is
      // The words where it begins, which the file's index says the place of.
      if (this.soon?.of !== titleOf(req)) {
        this.soon?.subtitles.close();
        this.soon = { of: titleOf(req), subtitles: this.newSubtitles() };
      }
      const { subtitles } = this.soon;
      subtitles.at(c.at);
      const words = this.subtitlesOf(c);
      if (words) subtitles.prepare(words);

      const info = await this.askServer(c, this.needsServer(c), true);
      const source = sourceOf(c, info);
      if (source?.TranscodingUrl) await hlsPart();
      // And the picture it begins with, in the app's memory.
      else if (source && this.opts.readAhead) {
        const bits = bitrateOf(source) ?? 0;
        const read = partsOf(this.opts.readAhead.address(this.pathOf(c, source, info), bits, true), new AbortController().signal);
        const film = await keyFrames(read);
        if (this.soon?.of === titleOf(req)) this.soon.keys = { of: source.Id, times: film?.times };
        subtitles.at(quickly(film?.times, c.at));
        if (film) await readStart(film, read, c.at, bits / 8);
      }
    } catch {
      // What's wrong is said once it's played.
    }
  }

  /** The settings a title plays with. Nothing is known of it yet when it's only asked for. */
  private propsOf(item: any) {
    return propsFor(this.opts.prefs(), item && this.opts.trackMemory(keptUnder(item)));
  }

  /** Keeps what was set: for this movie or show, or for everything. Undefined is as usual. */
  private keepProp(prop: PlayerProp, value: unknown) {
    if (inLook(prop)) this.cur?.item && this.opts.rememberTracks(keptUnder(this.cur.item), { look: { [prop]: value ?? PLAYER_DEFAULTS[prop] } });
    else if (REMEMBERED_PROPS.includes(prop)) this.opts.savePref(prop, value);
  }

  /** What plays of a title: which of its files, with which tracks, and how large. */
  private choose(req: PlayRequest, item: any, local?: LocalMedia): Current {
    const sources: any[] = item.MediaSources || [];
    const source = sources.find((m) => m.Id === (local ? local.entry.sourceId : req.mediaSourceId)) || sources[0];
    return {
      req,
      item,
      source,
      method: 'DirectPlay',
      ...firstTracks(req, source, item.Type === 'Episode' && item.SeriesId ? this.opts.trackMemory(item.SeriesId) : undefined),
      limit: this.quality.limitFor(req.session.server, source),
      started: false,
      at: (req.startTicks ?? 0) / TICKS,
      segments: [],
      skip: this.opts.skipPrefs?.() ?? {},
      skipped: new Set(),
      forceTranscode: false,
      burnedIn: false,
      local,
    };
  }

  /** A downloaded title plays with the details saved with it. The server may know more by now, such as its chapters. */
  private async freshen(c: Current, local: LocalMedia) {
    const s = c.req.session;
    const fresh = await this.api(s, `/Items/${c.item.Id}?userId=${s.userId}&fields=Chapters,Trickplay`).catch(() => undefined);
    if (!fresh || this.cur !== c) return;
    // The file's streams are the downloaded file's, whatever the server has now.
    c.item = { ...fresh, MediaSources: local.entry.item.MediaSources };
    this.pushState({ ...titles(c.item), ...chaptersOf(c.item) });
  }

  /**
   * Plays the downloaded file. A browser engine can't show every file (some codecs, some MKVs): then
   * the server's stream plays instead when it answers, and otherwise it says so.
   */
  private async loadLocal(c: Current, at: number, seq: number): Promise<void> {
    const local = c.local!;
    c.method = 'DirectPlay';
    c.playSessionId = undefined;
    c.burnedIn = false;
    c.playingLocal = true;
    this.canvasBlocked = isHdr(c.source) ? 'hdr' : undefined;
    this.pushState({ upscaling: this.upscalingState(), pictureMode: this.pictureModeState(), ...this.atQuality(c), loading: true, tracks: tracksOf(c), trickplay: undefined });

    const video = await this.videoReady();
    if (seq !== this.loadSeq) return;
    this.teardownStream(video);
    const opening = opened(video, this.where());
    // The app serves its files to the page with CORS allowed, so upscaling can read the frames.
    if (this.wantsCanvas() && !this.canvasBlocked) video.crossOrigin = 'anonymous';
    else video.removeAttribute('crossorigin');
    if (ownIn(c)) this.playOwn(c, video, local.url, at, opening.fail);
    else video.src = local.url;
    try {
      await withTimeout(opening.done, 20_000, 'The downloaded file didn’t open.');
      if (lacksPicture(c, video)) throw new Error('Its picture can’t be shown here.');
    } catch {
      if (seq !== this.loadSeq) return;
      if (this.own) return this.withoutOwn(c);
      c.playingLocal = false;
      // Stream it from the server instead, the way it plays when it isn't downloaded.
      c.local = { ...local, url: '' };
      try {
        return await this.load(c, at);
      } catch (e: any) {
        if (typeof e?.status === 'number') throw e;
        throw new Error('Marquee’s player can’t open this downloaded file. It plays from the server when you’re connected.');
      }
    }
    if (seq !== this.loadSeq) return;
    return this.begin(c, video, at, seq);
  }

  /**
   * The stream is open: sets it to where it starts, with the volume, speed, picture and subtitles
   * in use, and plays it (unless it was paused, and is only being opened again).
   */
  private async begin(c: Current, video: HTMLVideoElement, at: number, seq: number): Promise<void> {
    if (c.method === 'DirectPlay' && !this.takeSound(c, video)) {
      c.mixedUp = true;
      return this.load(c, c.at);
    }
    // hls.js starts at the right place by itself, unless the user has seeked since.
    if (this.hls) {
      if (Math.abs(c.at - at) > 0.5) video.currentTime = c.at;
    } else if (c.at > 0) {
      // One that begins begins at a key frame. The place it was at comes back exactly.
      if (!c.plays && !c.playingLocal) {
        if (!this.own) await Promise.race([this.findKeys(c), sleep(KEYS_MS)]);
        if (seq !== this.loadSeq) return;
        c.at = this.own ? (c.at === at && this.own.began) || c.at : quickly(c.keys?.times, c.at);
        this.subtitles.at(c.at);
        this.pushState({ position: c.at });
      }
      video.currentTime = c.at;
    }
    this.applyPictureProps();
    video.volume = Math.min(1, this.state.volume / 100);
    video.muted = this.state.muted;
    video.playbackRate = this.state.props.speed || 1;
    this.showSubtitles(c);
    if (!this.state.paused) {
      try {
        await video.play();
      } catch {
        // Autoplay was blocked (no recent click): show the controls paused; Play starts it.
        if (seq === this.loadSeq) this.pushState({ paused: true });
      }
      if (seq !== this.loadSeq) return;
    }
    c.plays = this.playsNow(c);
    if (c.method === 'DirectPlay') c.playsAsIs = true;
    this.quality.opened();
    this.moved();
    this.pushState({ loading: false, buffering: false, status: undefined, tracks: tracksOf(c), duration: this.duration(video) });
    this.subtitles.started();
    this.subtitlesChanged();
    this.keepAwake();
    this.syncUpscaler();
    void firstPicture(video).then(() => {
      if (seq !== this.loadSeq) return;
      if (c.method === 'DirectPlay' && !c.playingLocal) void this.findKeys(c);
      this.showPicture();
      this.pushState({ opening: false });
    });
  }

  private async getItem(s: Session, id: string) {
    const fields = 'Chapters,Trickplay,MediaSources,MediaStreams';
    try {
      return await this.api(s, `/Items/${id}?userId=${s.userId}&fields=${fields}`);
    } catch (e: any) {
      // Servers before 10.9 only have the longer address. Any other failure (no answer, signed out) is the same there.
      if (e?.status !== 400 && e?.status !== 404 && e?.status !== 405) throw e;
      return await this.api(s, `/Users/${s.userId}/Items/${id}?fields=${fields}`);
    }
  }

  /**
   * Ask the server how to play the item with the current track choices, and start the stream at `at` seconds.
   * Used to start, and again to switch audio, burn in a picture subtitle or fall back to converting.
   */
  private async load(c: Current, at: number): Promise<void> {
    const seq = ++this.loadSeq;
    c.at = at;
    window.clearTimeout(this.stallTimer);
    // The stream this one replaces: the server can stop converting it.
    this.freeConverter(c);
    // A download plays from this computer, unless it needs the server: for sound this player can't
    // take from the file, for a file it couldn't open, or after a failure mid-video.
    const local = !!c.local?.url && !c.forceTranscode;
    // Sound it can't decode is often in the file in another form too. (Not in place of a track picked by hand.)
    const plays = (x: any) => hears(x) || (!c.notOwn && ownsSound(c.source, x));
    if (local && !c.plays && c.req.audioIndex == null && !plays(soundOf(c))) c.audioIndex = standIn(soundsIn(c.source), c.audioIndex, plays) ?? c.audioIndex;
    const otherAudio = this.needsServer(c);
    if (local && !otherAudio) return this.loadLocal(c, at, seq);
    let info: any;
    try {
      info = (await this.plainAnswer(c, otherAudio)) ?? (await this.askServer(c, otherAudio));
    } catch (e) {
      // Tracks chosen while it played: those from before go on (reload).
      if (!local || c.plays) throw e;
      // It's only being opened, and there's no server: it plays with the sound this player can take from the file.
      const sounds = soundsIn(c.source).filter(hears);
      const chosen = hears(soundOf(c));
      c.audioIndex = (chosen ? sounds[0]?.Index : standIn(soundsIn(c.source), c.audioIndex, plays)) ?? NO_SOUND;
      if (seq !== this.loadSeq || this.cur !== c) return;
      if (chosen) this.notice('Without a connection, only the main audio track plays');
      else if (c.audioIndex === NO_SOUND) this.notice('Marquee can’t play this sound without the server');
      return this.loadLocal(c, at, seq);
    }
    c.playingLocal = false;
    if (seq !== this.loadSeq || this.cur !== c) return;
    return this.loadStream(c, at, seq, info, otherAudio);
  }

  /** Whether the chosen sound can't be had from the file as it is, so the server has to repackage or convert it. */
  private needsServer(c: Current): boolean {
    if (c.audioIndex == null || c.audioIndex === NO_SOUND || ownIn(c)) return false;
    // By itself a browser takes the first sound track it can decode, whichever the server or the file calls the default.
    const place = soundsIn(c.source).filter(hears).findIndex((x) => x.Index === c.audioIndex);
    return place < 0 || (place > 0 && (!PICKS_SOUND || !!c.mixedUp));
  }

  /** Has the file that's open play the chosen one of its sound tracks, where the page can choose. False when it can't tell which that is. */
  private takeSound(c: Current, video: Video): boolean {
    const found = Array.from(video.audioTracks ?? []);
    if (!found.length || c.audioIndex == null || this.own) return true;
    const sounds = soundsIn(c.source).filter(hears);
    const place = placeInFile(found, sounds, c.audioIndex);
    if (place < 0 && c.audioIndex !== NO_SOUND) return sounds[0]?.Index === c.audioIndex;
    found.forEach((t, i) => t.enabled !== (i === place) && (t.enabled = i === place));
    return true;
  }

  /** How the server would have it played. `early`: it's asked for ahead, and kept for when it is (prepare). */
  private askServer(c: Asked, otherAudio = false, early = false): Promise<any> {
    const { session: s, itemId, mediaSourceId } = c.req;
    const body = JSON.stringify({
      UserId: s.userId,
      MediaSourceId: mediaSourceId ?? c.source?.Id,
      AudioStreamIndex: c.audioIndex,
      SubtitleStreamIndex: c.subtitleIndex ?? -1,
      StartTimeTicks: 0,
      IsPlayback: true,
      AutoOpenLiveStream: true,
      EnableDirectPlay: !c.forceTranscode && !otherAudio && !c.limit,
      EnableDirectStream: !c.forceTranscode,
      EnableTranscoding: true,
      AllowVideoStreamCopy: !c.forceTranscode,
      AllowAudioStreamCopy: !c.forceTranscode,
      MaxStreamingBitrate: c.limit?.bitrate ?? MAX_BITRATE,
      DeviceProfile: within(browserProfile(!c.notOwn), c.limit),
    });
    const ask = () => this.api(s, `/Items/${itemId}/PlaybackInfo?userId=${s.userId}`, { method: 'POST', body });
    return early ? this.early.get(itemId + body, ask) : this.early.take(itemId + body, ask);
  }

  /** What the server said before the tracks were chosen, if it goes for them too: the file plays as it is, and nothing has to be drawn into its picture. */
  private async plainAnswer(c: Current, otherAudio: boolean): Promise<any> {
    const plain = c.plain;
    c.plain = undefined;
    if (!plain || otherAudio || c.limit || c.forceTranscode) return undefined;
    const info = await plain.catch(() => undefined);
    const source = info?.MediaSources?.find((m: any) => m.Id === c.source?.Id);
    const sub = source?.MediaStreams?.find((x: any) => x.Type === 'Subtitle' && x.Index === c.subtitleIndex);
    return source?.SupportsDirectPlay && !source.TranscodingUrl && !isImageSub(sub?.Codec) ? info : undefined;
  }

  private newSubtitles() {
    return new Subtitles(
      () => this.subtitlesChanged(),
      (notice) => this.notice(notice),
    );
  }

  private async loadStream(c: Current, at: number, seq: number, info: any, otherAudio: boolean): Promise<void> {
    const s = c.req.session;
    const source = sourceOf(c, info);
    if (!source) throw new Error('This video has nothing this browser can play.');
    // It doesn't convert, or not for this account.
    if (c.limit && !source.TranscodingUrl) return this.loadWhole(c, at);
    c.source = { ...c.source, ...source, MediaStreams: source.MediaStreams || c.source?.MediaStreams };
    c.playSessionId = info?.PlaySessionId;
    const sub = (c.source.MediaStreams || []).find((x: any) => x.Type === 'Subtitle' && x.Index === c.subtitleIndex);
    c.burnedIn = !!(sub && isImageSub(sub.Codec) && source.TranscodingUrl);

    let url: string;
    let hls = false;
    if (source.TranscodingUrl) {
      c.method = 'Transcode';
      url = s.server + source.TranscodingUrl;
      hls = /\.m3u8/i.test(source.TranscodingUrl) || source.TranscodingSubProtocol === 'hls';
    } else if (otherAudio && !c.forceTranscode) {
      // The file as is would play its default audio track: have the server send the chosen one.
      c.forceTranscode = true;
      return this.load(c, at);
    } else if (source.SupportsDirectPlay || source.SupportsDirectStream) {
      c.method = 'DirectPlay';
      const file = this.pathOf(c, source, info);
      if (at > 0 && !c.plays) void this.findKeys(c);
      url = this.opts.readAhead?.address(file, bitrateOf(c.source) ?? 0) ?? this.signed(s.server + file, s.token);
    } else {
      throw new Error('Your server can’t convert this video for the browser. Check its transcoding settings.');
    }

    this.canvasBlocked = isHdr(source) ? 'hdr' : undefined;
    const tp = trickplayFor(c.item, c.source.Id);
    this.pushState({
      upscaling: this.upscalingState(),
      pictureMode: this.pictureModeState(),
      ...this.atQuality(c),
      loading: true,
      tracks: tracksOf(c),
      trickplay: tp && {
        ...tp.view,
        url: this.signed(`${s.server}/Videos/${c.item.Id}/Trickplay/${tp.width}/{sheet}.jpg?mediaSourceId=${encodeURIComponent(tp.sourceId)}`, s.token),
      },
    });

    const video = await this.videoReady();
    if (seq !== this.loadSeq) return;
    this.teardownStream(video);
    const opening = opened(video, this.where());

    // Upscaling and picture modes read the video's frames, which a browser allows for another site's
    // file only when that server permits it (CORS). Jellyfin does by default, so the file is asked for
    // that way, and once more without when it doesn't open.
    const own = !hls && ownIn(c);
    const readable = !hls && !own && this.wantsCanvas() && !this.canvasBlocked;
    if (readable && (c.unread || this.closedServers.has(s.server))) this.canvasBlocked = 'unavailable';
    if (readable && !this.canvasBlocked) video.crossOrigin = 'anonymous';
    else video.removeAttribute('crossorigin');

    if (hls) {
      // The light build: Marquee fetches text subtitles itself and asks for one audio track at a
      // time, so hls.js's subtitle, alternate-audio and DRM parts would only be dead weight.
      const { default: Hls } = await hlsPart();
      if (seq !== this.loadSeq) return;
      if (Hls.isSupported()) {
        const h = new Hls({
          startPosition: at,
          // As on Android: a minute of what the server makes, which covers a short break in the connection.
          maxBufferLength: 60,
          // The first piece can take a slow server a while to convert.
          fragLoadPolicy: {
            default: {
              maxTimeToFirstByteMs: 30_000,
              maxLoadTimeMs: 120_000,
              timeoutRetry: { maxNumRetry: 2, retryDelayMs: 0, maxRetryDelayMs: 0 },
              errorRetry: { maxNumRetry: 3, retryDelayMs: 1000, maxRetryDelayMs: 8000 },
            },
          },
          xhrSetup: (xhr) => xhr.setRequestHeader('Authorization', authHeader(s.token)),
        });
        h.on(Hls.Events.ERROR, (_e, data) => {
          if (!data.fatal || this.hls !== h) return;
          const network = data.type === Hls.ErrorTypes.NETWORK_ERROR;
          const code = data.response?.code ?? 0;
          const error = network
            ? code
              ? new Error(`The server couldn’t convert this video (error ${code}).`)
              : unreachable('The connection to the server was lost.')
            : new Error(`This ${this.where()} couldn’t play the converted video.`);
          // Still opening: load() decides what to do.
          if (this.state.loading) return opening.fail(error);
          if (network) {
            // Refused rather than lost: the same request gets the same answer.
            if (code >= 400 && code < 500 && code !== 404 && code !== 408 && code !== 429) this.fail(error.message);
            else this.reconnect(this.state.position, !!code);
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && performance.now() - this.decodedAfresh > 15_000) {
            this.decodedAfresh = performance.now();
            h.recoverMediaError();
          } else if (!c.forceTranscode) {
            // The parts sent as they are can't be decoded here: have all of it converted.
            c.forceTranscode = true;
            void this.reload(this.state.position);
          } else this.fail(error.message);
        });
        h.on(Hls.Events.FRAG_LOADED, (_e, { frag }) => this.hls === h && this.pieceCame(c, frag.stats));
        this.hls = h;
        h.loadSource(url);
        h.attachMedia(video);
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        // Safari without Media Source Extensions (older iPhones) plays HLS itself; it needs the token in the address.
        video.src = this.signed(url, s.token);
      } else {
        throw new Error('This browser can’t play streamed video.');
      }
    } else if (own) this.playOwn(c, video, url, at, opening.fail);
    else video.src = url;

    try {
      await withTimeout(opening.done, 60_000, 'The server took too long to start the video.');
      if (!hls && lacksPicture(c, video)) throw new Error(`This ${this.where()} can’t show this video’s format.`);
    } catch (e) {
      if (seq !== this.loadSeq) return;
      if (this.own) return this.withoutOwn(c);
      // (What the Mac app reads ahead it hands on with that allowed.)
      if (video.crossOrigin && !this.opts.readAhead && !(await corsOk(url))) {
        if (seq !== this.loadSeq) return;
        c.unread = true;
        return this.loadStream(c, c.at, seq, info, otherAudio);
      }
      if (seq !== this.loadSeq) return;
      // Nothing has played yet, and it's only the smaller one that can't be had.
      if (c.limit && !c.plays && !isUnreachable(e)) return this.loadWhole(c, c.at);
      // The browser couldn't open what was sent as it is: have the server convert it (Jellyfin's own web app does the same).
      if (!c.forceTranscode && !isUnreachable(e)) {
        c.forceTranscode = true;
        return this.load(c, c.at);
      }
      throw e;
    }
    if (seq !== this.loadSeq) return;
    if (c.unread) this.closedServers.add(s.server);
    return this.begin(c, video, at, seq);
  }

  /** Plays a file whose sound the browser can't decode: that's done here (web/sound). `fail`: ends the wait for it to open. */
  private playOwn(c: Current, video: HTMLVideoElement, url: string, at: number, fail: (e: Error) => void) {
    const sound = soundOf(c);
    const own = (this.own = new OwnSound(
      video,
      {
        url,
        sound: soundsIn(c.source).indexOf(sound),
        codec: String(sound.Codec).toLowerCase(),
        length: (c.item.RunTimeTicks ?? 0) / TICKS,
        at,
        // One that begins begins at a key frame, as in begin().
        near: c.plays || c.playingLocal ? 0 : NEAR,
      },
      (e) => {
        if (this.own !== own) return;
        if (this.state.loading) fail(e);
        else void this.withoutOwn(c, this.state.position, true);
      },
    ));
  }

  /** It can't be decoded here after all: the server converts the sound. */
  private withoutOwn(c: Current, at = c.at, playing = false): Promise<void> {
    c.notOwn = true;
    return playing ? this.reload(at) : this.load(c, at);
  }

  /** The server can't make a smaller one of it: the file as it is, then. */
  private loadWhole(c: Current, at: number): Promise<void> {
    c.limit = undefined;
    c.whole = true;
    // Auto says nothing of what it tries at the start, but it has said that it's switching when something played before.
    if (this.quality.chosen !== 'auto' || c.plays) this.notice(NOT_CONVERTED);
    return this.load(c, at);
  }

  /** What's playing the video, for messages. */
  private where() {
    return this.opts.signsRequests ? 'player' : 'browser';
  }

  /** Shows the chosen subtitle, unless it's off or part of the picture, or for a moment the one that says what's said (electron/said.ts). */
  private showSubtitles(c: Current) {
    this.subtitles.show(this.subtitlesOf(c, c.said?.index) ?? this.subtitlesOf(c));
  }

  /** The video has skipped from one place to another. A little back is asking what they said there. */
  private skipped(c: Current, from: number, to: number) {
    const until = saidUntil(from, to, c.said?.until);
    if (until === undefined) return this.hush(c);
    if (c.said) return void (c.said.until = until);
    const index = saidIn((c.source?.MediaStreams || []) as StreamInfo[], c.audioIndex, c.subtitleIndex, (s) => !isImageSub(s.Codec) && !!(s.IsExternal || c.local || !c.source.IsRemote));
    if (index === undefined) return;
    c.said = { index, until };
    this.showSubtitles(c);
  }

  /** What was said has shown for long enough, or something else is wanted. */
  private hush(c: Current) {
    if (!c.said) return;
    c.said = undefined;
    this.showSubtitles(c);
  }

  /** `said`: that one, for a moment. */
  private subtitlesOf(c: Current, said?: number): Wanted | undefined {
    const index = said ?? c.subtitleIndex ?? -1;
    const sub = (c.source.MediaStreams || []).find((x: any) => x.Type === 'Subtitle' && x.Index === index);
    if (!sub || isImageSub(sub.Codec)) return undefined;
    const s = c.req.session;
    const codec = String(sub.Codec).toLowerCase();
    const key = `${c.source.Id} ${index}`;
    const unasked = said !== undefined;
    return {
      // Without the server there may be less of it than somebody gets who chooses it.
      key: unasked && !this.subtitles.has(key) ? `${key} said` : key,
      unasked,
      index,
      codec,
      styled: STYLED.has(codec) && this.state.props['sub-ass-override'] !== 'force',
      saved: c.local?.subtitles.find((x) => x.index === index),
      // One the server gets from elsewhere itself it passes on only as a whole.
      file: sub.IsExternal ? undefined : c.local?.url || (c.source.IsRemote ? undefined : this.fileOf(c)),
      server: unasked && !sub.IsExternal ? undefined : (format, stopped) => fetch(`${s.server}/Videos/${c.item.Id}/${c.source.Id}/Subtitles/${index}/0/Stream.${format}`, { headers: { Authorization: authHeader(s.token) }, signal: stopped }),
      // They come from the server, so a download has them only while there's a connection.
      fonts: () => (c.local && !navigator.onLine ? [] : this.fontUrls(c)),
    };
  }

  /** The fonts attached to the video. The renderer's worker fetches them itself and can't send headers. */
  private fontUrls(c: Current): string[] {
    const s = c.req.session;
    return ((c.source.MediaAttachments || []) as any[])
      .filter(isFontAttachment)
      .map((a) => this.signed(`${s.server}${a.DeliveryUrl || `/Videos/${c.item.Id}/${c.source.Id}/Attachments/${a.Index}`}`, s.token));
  }

  /**
   * An address the page loads without being able to add headers (the video, thumbnails, fonts).
   * The Mac app signs those requests itself; a browser needs the token in the address, as ApiKey:
   * Jellyfin 12 refuses the old api_key spelling. Addresses the server made keep the token it put in.
   */
  private signed(url: string, token: string): string {
    if (this.opts.signsRequests || /[?&](ApiKey|api_key)=/i.test(url)) return url;
    return `${url}${url.includes('?') ? '&' : '?'}ApiKey=${encodeURIComponent(token)}`;
  }

  /** The parts to skip and the next episode. Fetched beside the video, which doesn't wait for them. */
  private async loadExtras(c: Current) {
    const s = c.req.session;
    void findSegments({
      ask: () => this.api(s, `/MediaSegments/${c.item.Id}`),
      saved: c.local?.entry.segments,
      get: (path) => this.api(s, `${path}&userId=${s.userId}`),
      item: () => c.item,
      still: () => this.cur === c,
      keep: (segments) => void (c.segments = segments),
    });
    if (c.item.Type !== 'Episode' || !c.item.SeriesId) return;
    let next: any;
    try {
      const eps = await this.api(s, `/Shows/${c.item.SeriesId}/Episodes?userId=${s.userId}&startItemId=${c.item.Id}&limit=2&isMissing=false&fields=MediaSources`);
      next = (eps?.Items || [])[1];
    } catch {
      // Offline: the next episode that's downloaded, if there is one.
      next = await this.opts.nextDownloaded?.(c.item).catch(() => null);
    }
    if (!followsOn(c.item, next)) return;
    c.next = next;
    if (this.cur !== c) return;
    this.pushState({ hasNext: true });
    if (c.started) this.setMediaSession(c);
  }

  // ---------- Video element ----------

  private wired = new WeakSet<HTMLVideoElement>();

  private wireVideo(v: HTMLVideoElement) {
    if (this.wired.has(v)) return;
    this.wired.add(v);
    const mine = () => this.video === v && !!this.cur;
    v.addEventListener('loadedmetadata', () => {
      if (mine() && v.videoWidth && v.videoHeight) this.opts.videoSize?.({ width: v.videoWidth, height: v.videoHeight });
    });
    v.addEventListener('timeupdate', () => {
      if (!mine() || this.state.loading) return;
      this.state.position = v.currentTime;
      this.subtitles.at(v.currentTime);
      if (this.cur?.said && isOver(v.currentTime, this.cur.said.until)) this.hush(this.cur);
      // Playing past where the connection dropped: the next drop starts counting afresh.
      if (this.retries && !this.retryTimer && v.currentTime > this.retryAt + 3) this.retries = 0;
      this.updatePrompt();
      this.pushState({ bufferedTo: this.bufferedTo(v) }, false);
      const now = performance.now();
      if (now - this.lastPositionPush > 1000) {
        this.lastPositionPush = now;
        this.setPositionState(v);
      }
    });
    v.addEventListener('durationchange', () => mine() && this.pushState({ duration: this.duration(v) }));
    v.addEventListener('play', () => mine() && this.onPause(false));
    // One that failed stops too, and nobody asked for that: it plays on once it's back.
    v.addEventListener('pause', () => mine() && !v.ended && !v.error && this.onPause(true));
    for (const ev of ['waiting', 'seeking'])
      v.addEventListener(ev, () => {
        if (!mine()) return;
        // The browser's own controls (picture in picture, an iPhone's full screen) can move it too.
        if (ev === 'seeking' && !this.state.loading) {
          this.state.position = v.currentTime;
          this.subtitles.at(v.currentTime);
        }
        if (ev === 'seeking') this.moved();
        else if (this.before) this.before.waited = true;
        this.pushState({ buffering: true, status: this.retries ? RECONNECTING : undefined });
        this.watchStall();
      });
    v.addEventListener('progress', () => mine() && this.state.buffering && this.watchStall());
    for (const ev of ['playing', 'canplay', 'seeked'])
      v.addEventListener(ev, () => {
        if (!mine() || !this.state.buffering || this.state.loading) return;
        window.clearTimeout(this.stallTimer);
        // The file comes again by itself: there's no need to open it anew.
        if (!this.hls) this.retryTimer = void window.clearTimeout(this.retryTimer);
        this.pushState({ buffering: false, status: undefined });
      });
    v.addEventListener('seeked', () => {
      if (!mine()) return;
      window.clearTimeout(this.seekTimer);
      this.seekTimer = window.setTimeout(() => {
        if (this.cur?.started) this.report('/Sessions/Playing/Progress', this.progressBody({ EventName: 'TimeUpdate' }));
      }, 800);
    });
    v.addEventListener('volumechange', () => {
      if (!mine()) return;
      const volume = Math.round(v.volume * 100);
      this.pushState({ volume, muted: v.muted });
      this.opts.saveVolume({ volume, muted: v.muted });
    });
    v.addEventListener('ended', () => mine() && this.onEof());
    v.addEventListener('error', () => {
      // Errors while starting are handled by load(); this is for failures mid-video.
      if (!mine() || this.state.loading || this.hls) return;
      const c = this.cur!;
      const at = this.state.position;
      if (this.own) return void this.withoutOwn(c, at, true);
      const error = mediaError(v, this.where());
      if (c.playingLocal && c.local) {
        // The downloaded file stopped playing: carry on from the server.
        c.local = { ...c.local, url: '' };
        void this.reload(at);
      } else if (isUnreachable(error) || !navigator.onLine) this.reconnect(at);
      else if (!c.forceTranscode) {
        c.forceTranscode = true;
        void this.reload(at);
      } else this.fail(error.message);
    });
  }

  // ---------- When the connection drops ----------

  /** Tries again from `at` after a wait that grows (RETRY_MS), or as soon as the network is back. `afresh`: ask the server for a new stream. */
  private reconnect(at: number, afresh = !this.hls) {
    if (!this.cur || this.retryTimer) return;
    const wait = RETRY_MS[this.retries];
    if (wait === undefined) return this.fail('The connection to the server was lost.');
    this.retries++;
    this.retryAt = at;
    this.retryAfresh = afresh;
    // A converted stream plays on from what it has already; the spinner comes when that runs out.
    if (afresh || this.state.buffering) this.pushState({ buffering: true, status: RECONNECTING });
    this.retryTimer = window.setTimeout(() => this.retryNow(), wait);
  }

  private async retryNow() {
    const c = this.cur;
    const turn = this.retryTimer;
    if (!c || !turn) return;
    window.clearTimeout(turn);
    // Still counted as waiting while the server is asked whether it's there: see opening().
    const there = await answers(c.req.session.server);
    if (this.cur !== c || this.retryTimer !== turn) return;
    this.retryTimer = undefined;
    if (!there) this.reconnect(this.retryAt, this.retryAfresh);
    else if (this.hls && !this.retryAfresh) this.hls.startLoad();
    else void this.reload(this.retryAt);
  }

  private endRetries() {
    window.clearTimeout(this.retryTimer);
    window.clearTimeout(this.stallTimer);
    this.retryTimer = undefined;
    this.retries = 0;
  }

  /**
   * A file can stop arriving without an error (the network changed, the computer slept), and a
   * browser takes half a minute to give up on a server that's gone. So once nothing has come for a
   * few seconds the server is asked whether it's there. hls.js has time limits of its own.
   */
  private watchStall() {
    window.clearTimeout(this.stallTimer);
    const c = this.cur;
    if (!c || this.hls || c.playingLocal) return;
    const wait = (ms: number, then: () => void) => {
      const id = (this.stallTimer = window.setTimeout(() => waiting(id) && then(), ms));
    };
    const waiting = (id?: number) => this.stallTimer === id && this.cur === c && this.state.buffering && !this.state.loading;
    wait(QUIET_MS, async () => {
      const id = this.stallTimer;
      const there = await answers(c.req.session.server);
      if (!waiting(id)) return;
      if (there) wait(STALL_MS, () => this.reconnect(this.state.position));
      else this.reconnect(this.state.position);
    });
  }

  // ---------- Quality (electron/quality.ts) ----------

  /** For the controls: the quality, and the file to make the timeline's pictures of. While a smaller one plays the connection has nothing left for those. */
  private atQuality(c: Current): Pick<OverlayState, 'quality' | 'file'> {
    const file = c.local?.url || (c.limit ? undefined : this.fileOf(c));
    return { quality: c.playingLocal ? undefined : this.quality.state(c.source, c.limit), file: file && fileForStills(c.source, file) };
  }

  /** Where the server has the file as it is, for playing it. */
  private pathOf(c: Current, source: any, info: any) {
    return (
      `/Videos/${c.item.Id}/stream?static=true&mediaSourceId=${encodeURIComponent(source.Id)}` +
      `&deviceId=${encodeURIComponent(this.opts.deviceId())}` +
      (info?.PlaySessionId ? `&playSessionId=${encodeURIComponent(info.PlaySessionId)}` : '')
    );
  }

  /** The same for reading parts of it. */
  private fileOf(c: Current) {
    const { server, token } = c.req.session;
    return this.signed(`${server}/Videos/${c.item.Id}/stream?static=true&mediaSourceId=${encodeURIComponent(c.source?.Id)}`, token);
  }

  private setQuality(q: Quality) {
    const c = this.cur;
    if (!c || this.state.quality?.chosen === q) return;
    this.quality.picked = q;
    c.whole = false;
    this.setLimit(c, this.quality.limitFor(c.req.session.server, c.source));
  }

  /** At another quality, from where it is now. */
  private setLimit(c: Current, limit: Limit | undefined, at = this.now()) {
    const same = c.limit === limit;
    c.limit = limit;
    this.pushState(this.atQuality(c));
    if (same) return undefined;
    if (c.playsAsIs) c.forceTranscode = false;
    return this.reload(at);
  }

  /** The video is in another place now, or another stream: what it waits for there says nothing about the connection yet. */
  private moved() {
    this.quality.moved();
    this.before = undefined;
    this.kept = 0;
  }

  /** A piece of a converted video is here. Its speed counts from its first byte: before that the server was making it. */
  private pieceCame(c: Current, { loaded, loading }: { loaded: number; loading: { first: number; end: number } }) {
    const speed = (loaded * 8000) / Math.max(1, loading.end - loading.first);
    const was = c.pieces;
    c.pieces = was ? was + (speed - was) * 0.3 : speed;
    if (c.limit) this.quality.brings(c.pieces);
  }

  /** Once a second: how much the app has ready for this player. */
  private async measure() {
    const [c, v] = [this.cur, this.video];
    const { readAhead } = this.opts;
    const kept = readAhead && c?.method === 'DirectPlay' && !c.playingLocal ? await readAhead.kept().catch(() => undefined) : undefined;
    if (this.cur !== c || !v) return;
    this.kept = kept ? (kept.bytes * 8) / (bitrateOf(c?.source) ?? Infinity) : 0;
    if (this.kept && this.state.paused) this.pushState({ bufferedTo: this.bufferedTo(v) }, false);
    // What there was of it has played.
    if (kept?.over && this.state.buffering && !this.state.loading) this.reconnect(this.state.position);
  }

  /** How far it's here without a gap, with what the app has ready. */
  private bufferedTo(v: Video) {
    const to = bufferedEnd(v);
    return to && Math.min(to + this.kept, this.duration(v) || Infinity);
  }

  /** Once a second: whether the connection keeps up with the video, and what then, when that's left to Marquee. */
  private keepUp() {
    const [c, v] = [this.cur, this.video];
    if (!c?.started || !v || this.opening() || this.retryTimer || c.playingLocal) return this.moved();
    if (c.whole) return;
    const [at, before] = [{ now: performance.now(), played: v.currentTime, loaded: this.bufferedTo(v) ?? v.currentTime, waited: this.state.buffering }, this.before];
    this.before = at;
    if (!before || this.state.paused) return;
    // A page in the background is asked less often than once a second.
    const passed = (at.now - before.now) / 1000;
    const came = this.hls ? (c.pieces ?? 0) : (Math.max(0, at.loaded - before.loaded) * (bitrateOf(c.source) ?? 0)) / passed;
    const look = { passed, played: at.played - before.played, rate: v.playbackRate, ahead: at.loaded - at.played, waited: before.waited, came };
    const limit = this.quality.second(c.req.session.server, c.source, c.limit, look);
    if (!limit) return;
    this.notice(comingDown(limit));
    // It couldn't be had: this one stays as it is.
    void this.setLimit(c, limit)?.then(() => c.limit !== limit && (c.whole = true));
  }

  /** The stream is still being opened, or waiting to be tried again: Play, Pause and seeking set how it starts. */
  private opening() {
    return this.state.loading || (!!this.retryTimer && this.retryAfresh);
  }

  // ---------- While it plays ----------

  /** A short note over the video, shown once. */
  private notice(text: string) {
    this.pushState({ notice: noteOf(text) });
  }

  /**
   * Keeps the screen on while the video plays. A browser does that by itself for a <video> it can
   * see, but not for the canvas upscaling draws on.
   */
  private keepAwake() {
    const on = this.active && !!this.cur && !this.state.paused;
    if (this.opts.playing) return this.opts.playing(on);
    if (!on) {
      void this.wake?.release().catch(() => undefined);
      this.wake = undefined;
      return;
    }
    if ((this.wake && !this.wake.released) || document.visibilityState !== 'visible') return;
    navigator.wakeLock?.request('screen').then(
      (w) => {
        const wanted = this.active && !this.state.paused && (!this.wake || this.wake.released);
        if (wanted) this.wake = w;
        else void w.release();
      },
      () => undefined, // not allowed now (battery saver, say)
    );
  }

  private duration(v: HTMLVideoElement) {
    return isFinite(v.duration) && v.duration > 0 ? v.duration : this.state.duration;
  }

  private onPause(paused: boolean) {
    if (paused === this.state.paused) return;
    this.pushState({ paused });
    this.keepAwake();
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = paused ? 'paused' : 'playing';
    if (this.cur?.started) this.report('/Sessions/Playing/Progress', this.progressBody({ EventName: paused ? 'Pause' : 'Unpause' }));
  }

  private teardownStream(v: HTMLVideoElement) {
    this.holdPicture(v);
    this.disposeUpscaler();
    this.hls?.destroy();
    this.hls = undefined;
    this.own?.destroy();
    this.own = undefined;
    v.removeAttribute('src');
    v.load();
  }

  /**
   * Keeps the last picture on screen when its stream goes: until the next one's first picture, and
   * while the player fades away. Without it the video blinks to black.
   */
  private holdPicture(v: HTMLVideoElement) {
    const still = this.stillCanvas;
    if (!still || this.state.opening || v.readyState < 2 || !v.videoWidth) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(still.clientWidth * dpr);
    const h = Math.round(still.clientHeight * dpr);
    const to = w && h ? still.getContext('2d') : null;
    if (!to) return;
    still.width = w;
    still.height = h;
    try {
      const drawn = this.upscaler?.frame();
      if (drawn) to.drawImage(drawn, 0, 0, w, h);
      else {
        const { fit, zoom } = this.upscaleView();
        const [x, y] = [w / v.videoWidth, h / v.videoHeight];
        const s = (fit === 'cover' ? Math.max(x, y) : Math.min(x, y)) * zoom;
        to.drawImage(v, (w - v.videoWidth * s) / 2, (h - v.videoHeight * s) / 2, v.videoWidth * s, v.videoHeight * s);
      }
    } catch {
      return; // the browser won't hand the picture over
    }
    still.style.filter = v.style.filter;
    still.classList.add('on');
  }

  /** The video has a picture of its own again: the held one fades. */
  private showPicture() {
    this.stillCanvas?.classList.remove('on');
  }

  /** Restart the stream at `at` (a track change that needs the server, a fallback, a new try). Keeps paused/playing. */
  private async reload(at: number): Promise<void> {
    const c = this.cur;
    if (!c) return;
    try {
      await this.load(c, at);
    } catch (e: any) {
      if (this.cur !== c) return;
      // A download goes on without the server; it's only the change that can't be made.
      if (isUnreachable(e) && !c.playingLocal) return this.reconnect(c.at, true);
      const why = e?.message || String(e);
      if (!this.undo(c)) return this.fail(why);
      this.notice(`Couldn’t switch. ${why}`);
      // Still playing: nothing was taken away yet.
      if (c.playingLocal && !this.state.loading) return void (c.plays = this.playsNow(c));
      return this.reload(c.at);
    }
  }

  private playsNow(c: Current): Current['plays'] {
    return { audio: c.audioIndex, sub: c.subtitleIndex, converted: c.forceTranscode, limit: c.limit, picked: this.quality.picked };
  }

  /** Back to the tracks and the quality that played before the ones just chosen. False when it isn't about those. */
  private undo(c: Current): boolean {
    const was = c.plays;
    c.plays = undefined;
    const [audio, sub] = [was?.audio !== c.audioIndex, (was?.sub ?? -1) !== (c.subtitleIndex ?? -1)];
    if (!was || !(audio || sub || was.limit !== c.limit)) return false;
    c.tried = { audio: audio ? c.audioIndex : undefined, sub: sub ? c.subtitleIndex : undefined };
    c.audioIndex = was.audio;
    c.subtitleIndex = was.sub;
    c.forceTranscode = was.converted;
    c.limit = was.limit;
    this.quality.picked = was.picked;
    this.pushState({ tracks: tracksOf(c), ...this.atQuality(c) });
    this.rememberTracks(c, { audio, sub });
    return true;
  }

  private onEof() {
    if (this.cur?.next && !this.cur.stay && this.autoplaysNext()) void this.playNext();
    else void this.stop();
  }

  private autoplaysNext() {
    return this.opts.autoplayNext?.() ?? true;
  }

  /** The video can't go on: the player closes, and the page says why and offers to try again from here. */
  private fail(message: string, itemId = this.cur?.item.Id) {
    this.emit({ type: 'error', message, at: itemId ? { itemId, positionTicks: Math.round(this.state.position * TICKS) } : undefined });
    this.stop();
  }

  /** The video that's open is over: the server hears where it was left. Resolves once it has. */
  private reportStopped(): Promise<void> {
    const c = this.cur;
    let sent = this.reports.pending ?? Promise.resolve();
    if (!c) return sent;
    window.clearInterval(this.progressTimer);
    if (c.started) {
      c.started = false;
      sent = this.report('/Sessions/Playing/Stopped', this.progressBody());
    }
    this.freeConverter(c);
    return sent;
  }

  /** Has the server stop converting the stream that was playing, rather than find out for itself later. */
  private freeConverter(c: Current) {
    const id = c.method === 'Transcode' ? c.playSessionId : undefined;
    if (!id) return;
    c.playSessionId = undefined;
    this.api(c.req.session, `/Videos/ActiveEncodings?deviceId=${encodeURIComponent(this.opts.deviceId())}&playSessionId=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }).catch(() => undefined);
  }

  /** Close the player and go back to the app. */
  async stop() {
    const seq = ++this.playSeq;
    this.loadSeq++;
    this.endRetries();
    const was = this.cur;
    // The player closes at once and the server hears in the background: waiting for its answer
    // kept the video playing for as long as a slow server took to reply.
    const reported = this.reportStopped();
    this.cur = undefined;
    this.reading.abort();
    this.reading = new AbortController();
    this.subtitles.close();
    window.clearInterval(this.statsTimer);
    window.clearInterval(this.keepTimer);
    this.statsTimer = undefined;
    if (this.video) this.teardownStream(this.video);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    this.clearMediaSession();
    const { volume, muted, fullscreen } = this.state;
    // The app's window may stay there without a video.
    this.state = { ...blankState(), volume, muted, fullscreen: !!this.opts.setFullScreen && fullscreen };
    this.setActive(false);
    this.keepAwake();
    if (was) this.opts.videoSize?.(null);
    // Screens refresh on 'ended', so it waits until the server has the new resume point. If another
    // video has opened since, they refresh when that one ends.
    await reported;
    if (was && seq === this.playSeq) this.emit({ type: 'ended' });
  }

  // ---------- Commands from the controls ----------

  command(c: OverlayCommand) {
    // The controls show from the click on Play, before the server has said what the video is. These
    // work from then on; the rest need the video.
    switch (c.type) {
      case 'stop':
        return void this.stop();
      case 'toggle-pause':
        return this.setPaused(!this.state.paused);
      case 'fullscreen':
        return this.toggleFullscreen();
      case 'seek':
        return this.pick(c.to);
      case 'seek-rel': {
        const from = this.now();
        this.seek(from + c.by);
        if (this.cur && this.running()) this.skipped(this.cur, from, from + c.by);
        return;
      }
      case 'volume':
        return this.setVolume(c.value, false);
      case 'volume-rel':
        return this.setVolume(Math.round(this.state.volume) + c.by, c.by > 0 ? false : this.state.muted);
      case 'toggle-mute':
        return this.setVolume(this.state.volume, !this.state.muted);
      case 'sub-lift':
        if (this.subLift === clamp(c.pct, 0, 90) && this.subTop === clamp(c.top ?? 0, 0, 60)) return;
        this.subLift = clamp(c.pct, 0, 90);
        this.subTop = clamp(c.top ?? 0, 0, 60);
        for (const cb of this.subtitleListeners) cb();
        return;
      case 'sub-hide':
        this.host?.toggleAttribute('data-scrubbing', c.on);
        return;
      case 'shade':
        this.shade = c.on;
        this.host?.toggleAttribute('data-shade', c.on);
        return;
      case 'set':
        if (!(c.prop in PLAYER_DEFAULTS) || UNSUPPORTED.includes(c.prop)) return;
        this.pushState({ props: { ...this.state.props, [c.prop]: c.value } });
        this.applyProp(c.prop);
        this.keepProp(c.prop, c.value);
        return;
      case 'reset': {
        const props = { ...this.state.props } as Record<string, unknown>;
        for (const p of c.props) if (p in PLAYER_DEFAULTS) props[p] = PLAYER_DEFAULTS[p];
        this.pushState({ props: props as PlayerProps });
        for (const p of c.props) {
          this.applyProp(p);
          this.keepProp(p, undefined);
        }
        return;
      }
    }
    const v = this.video;
    const cur = this.cur;
    if (!v || !cur) return;
    switch (c.type) {
      case 'chapter': {
        const to = chapterFrom(this.state.chapters, this.now(), c.by);
        if (to === undefined) {
          this.notice('Last chapter');
          break;
        }
        this.seek(to);
        const name = chapterAt(this.state, to);
        if (name && this.state.chapters.length > 1) this.notice(name);
        break;
      }
      case 'aid':
        if (c.id !== 'no') this.setAudio(c.id);
        break;
      case 'sid':
        this.setSub(c.id === 'no' ? -1 : c.id);
        break;
      case 'cycle': {
        const list = this.state.tracks.filter((t) => t.type === c.prop);
        const next = trackAfter(list, c.prop === 'sub' ? cur.tried?.sub ?? cur.subtitleIndex : cur.tried?.audio ?? cur.audioIndex);
        if (next === undefined) {
          if (cur.source) this.notice(c.prop === 'sub' ? 'No subtitles' : 'Only one audio track');
          break;
        }
        if (c.prop === 'sub') this.setSub(next);
        else this.setAudio(next);
        this.notice(trackNotice(list, next));
        break;
      }
      case 'skip': {
        // The Skip button (or its key): to the end of the segment playing now, or on to the next episode.
        const act = this.segmentNow(cur);
        if (act.kind === 'button') {
          this.seek(act.seg.end);
          this.pushState({ prompt: undefined });
        } else if (act.kind === 'next') void this.playNext();
        break;
      }
      case 'next':
        void this.playNext();
        break;
      case 'stay':
        cur.stay = true;
        this.pushState({ prompt: undefined });
        break;
      case 'stats':
        this.toggleStats();
        break;
      case 'quality':
        this.setQuality(c.quality);
        break;
      case 'upscaling':
      case 'picture-mode':
        if (c.type === 'upscaling') this.opts.saveUpscaling?.(c.on);
        else this.opts.savePictureMode?.(c.mode);
        // A file opened while neither was on wasn't asked for in the way that lets its frames be read.
        if (this.wantsCanvas() && cur.method === 'DirectPlay' && !this.own && !v.crossOrigin && !this.canvasBlocked) {
          this.pushState({ upscaling: this.upscalingState(), pictureMode: this.pictureModeState() });
          void this.reload(v.currentTime);
        } else this.syncUpscaler();
        break;
    }
  }

  /** The video, once there's one whose place and sound can be changed: null while it's being opened. */
  private running() {
    return this.video && this.cur && !this.opening() ? this.video : null;
  }

  /** Where the video is, or where it will start while its stream is being opened. */
  private now() {
    return this.running()?.currentTime ?? this.state.position;
  }

  private seek(to: number) {
    const v = this.running();
    const t = clamp(to, 0, (v ? this.duration(v) : this.state.duration) || Infinity);
    const c = this.cur;
    // Where it has to be loaded from anyway, it comes at a better quality, if the connection has become fast enough.
    const better = v && c?.limit && !isLoaded(v, t) && this.quality.better(c.req.session.server, c.source, c.limit);
    if (better) void this.setLimit(c, better.limit, t);
    else if (v) v.currentTime = t;
    else if (c) c.at = this.retryAt = t;
    this.pushState({ position: t });
  }

  /** A place picked on the timeline: if it has to be loaded first, the key frame before it does, which is also what the picture over the timeline shows. */
  private pick(to: number) {
    const v = this.running();
    this.seek(v && this.cur?.keys?.times && !isLoaded(v, to) ? quickly(this.cur.keys.times, to, v.currentTime) : to);
  }

  /** Finds out where the key frames are of the file that plays, unless that's known. */
  private findKeys(c: Current): Promise<void> {
    const known = c.keys;
    if (known && known.of === c.source.Id) return known.found ?? Promise.resolve();
    const keys: Keys = (c.keys = { of: c.source.Id });
    const [file, { signal }] = [this.fileOf(c), this.reading];
    const found = keyFrames(partsOf(file, signal), indexAt(file, signal)).then(
      (film) => void (keys.times = film?.times),
      () => void (c.keys === keys && (c.keys = undefined)), // it may answer the next time
    );
    keys.found = found;
    return found;
  }

  private setPaused(on: boolean) {
    const v = this.running();
    if (!v) this.pushState({ paused: on });
    else if (on) v.pause();
    else v.play().catch(() => undefined);
  }

  private setVolume(to: number, muted: boolean) {
    const volume = clamp(to, 0, 100);
    if (this.video && this.cur) {
      // "volumechange" tells the controls, and keeps it for next time.
      this.video.volume = volume / 100;
      this.video.muted = muted;
    } else {
      this.pushState({ volume, muted });
      this.opts.saveVolume({ volume, muted });
    }
  }

  private applyProp(p: PlayerProp) {
    if (p === 'sub-ass-override' && this.cur) this.showSubtitles(this.cur);
    const v = this.video;
    if (!v) return;
    if (p === 'speed') v.playbackRate = Number(this.state.props.speed) || 1;
    if (p === 'brightness' || p === 'contrast' || p === 'saturation' || p === 'panscan' || p === 'video-zoom') this.applyPictureProps();
  }

  // ---------- Upscaling (src/web/upscaler.ts) ----------

  private upscalingOn() {
    return this.opts.upscaling?.() ?? true;
  }

  private pictureMode(): PictureMode {
    return this.opts.pictureMode?.() ?? 'standard';
  }

  /** Whether the frames go through the canvas: upscaling on, or a picture mode other than Standard. */
  private wantsCanvas() {
    return this.upscalingOn() || this.pictureMode() !== 'standard';
  }

  private pictureModeState(): PictureModeState {
    const mode = this.pictureMode();
    return { mode, blocked: mode === 'standard' ? undefined : this.canvasBlocked };
  }

  private upscalingState(): UpscalingState {
    const s = this.upscaleStatus;
    return { on: this.upscalingOn(), blocked: this.canvasBlocked, active: s ? { from: s.from, to: s.to } : undefined };
  }

  private upscaleView(): UpscaleView {
    const p = this.state.props;
    return { fit: Number(p.panscan) > 0 ? 'cover' : 'contain', zoom: Math.pow(2, Number(p['video-zoom']) || 0), upscale: this.upscalingOn(), mode: this.pictureMode() };
  }

  /** Starts or stops the upscaler (which also applies the picture mode) to match the settings and the playing video. */
  private syncUpscaler() {
    const v = this.video;
    const canvas = this.canvas;
    const want = !!this.cur && !!v && !!canvas && this.wantsCanvas() && !this.canvasBlocked;
    if (!want) this.disposeUpscaler();
    else if (this.upscaler) this.upscaler.refresh();
    else {
      try {
        this.upscaler = new Upscaler(
          canvas!,
          v!,
          () => this.upscaleView(),
          (status) => {
            this.upscaleStatus = status;
            this.pushState({ upscaling: this.upscalingState() });
          },
          () => {
            this.upscaler = undefined;
            this.canvasBlocked = 'unavailable';
            this.pushState({ upscaling: this.upscalingState(), pictureMode: this.pictureModeState() });
          },
        );
      } catch (e) {
        console.warn('Upscaling and picture modes aren’t available here:', e);
        this.canvasBlocked = 'unavailable';
      }
    }
    this.pushState({ upscaling: this.upscalingState(), pictureMode: this.pictureModeState() });
  }

  private disposeUpscaler() {
    this.upscaler?.dispose();
    this.upscaler = undefined;
    this.upscaleStatus = null;
  }

  /** Picture adjustments the browser can do with CSS: brightness, contrast, saturation, fill and zoom. */
  private applyPictureProps() {
    const v = this.video;
    if (!v) return;
    const p = this.state.props;
    const f = (n: number) => Math.max(0, 1 + Number(n || 0) / 100);
    const filter = `brightness(${f(p.brightness)}) contrast(${f(p.contrast)}) saturate(${f(p.saturation)})`;
    v.style.filter = filter === 'brightness(1) contrast(1) saturate(1)' ? '' : filter;
    if (this.canvas) this.canvas.style.filter = v.style.filter;
    this.upscaler?.refresh();
    v.style.objectFit = Number(p.panscan) > 0 ? 'cover' : 'contain';
    const zoom = Math.pow(2, Number(p['video-zoom']) || 0);
    v.style.transform = zoom === 1 ? '' : `scale(${zoom})`;
  }

  private setAudio(id: number) {
    const c = this.cur;
    if (c) c.tried = undefined;
    if (!c || c.audioIndex === id) return;
    this.hush(c);
    c.audioIndex = id;
    if (c.playsAsIs) c.forceTranscode = false;
    this.pushState({ tracks: tracksOf(c) });
    this.trackChanged(c, 'audio');
    // Another track of the file that's playing: at once, with nothing to open again.
    if (c.method === 'DirectPlay' && !this.own && !ownIn(c) && !this.opening() && this.video && !this.needsServer(c) && this.takeSound(c, this.video)) {
      c.plays = this.playsNow(c);
      return;
    }
    void this.reload(this.now());
  }

  private setSub(id: number) {
    const c = this.cur;
    if (c) c.tried = undefined;
    if (!c) return;
    this.hush(c);
    if ((c.subtitleIndex ?? -1) === id) return;
    const wasBurnedIn = c.burnedIn;
    c.subtitleIndex = id;
    const sub = (c.source.MediaStreams || []).find((x: any) => x.Type === 'Subtitle' && x.Index === id);
    this.pushState({ tracks: tracksOf(c) });
    this.trackChanged(c, 'sub');
    // Picture subtitles are burned in by the server, so turning one on or off restarts the stream.
    if (wasBurnedIn || (sub && isImageSub(sub.Codec))) {
      if (c.playsAsIs) c.forceTranscode = false;
      this.subtitles.show();
      const next = this.subtitlesOf(c);
      if (next) this.subtitles.prepare(next);
      return void this.reload(this.now());
    }
    if (c.plays) c.plays.sub = id;
    this.showSubtitles(c);
  }

  /** Report a track change, and keep it as the show's choice (a change during playback is the user's pick). */
  private trackChanged(c: Current, which: 'audio' | 'sub') {
    if (!c.started) return;
    this.report('/Sessions/Playing/Progress', this.progressBody({ EventName: which === 'sub' ? 'SubtitleTrackChange' : 'AudioTrackChange' }));
    this.rememberTracks(c, { audio: which === 'audio', sub: which === 'sub' });
  }

  private rememberTracks(c: Current, which: { audio?: boolean; sub?: boolean }) {
    if (c.item.Type !== 'Episode' || !c.item.SeriesId) return;
    const streams = c.source.MediaStreams || [];
    const patch = {
      audio: which.audio ? audioChoice(streams, c.audioIndex) : undefined,
      sub: which.sub ? subChoice(streams, c.subtitleIndex) : undefined,
    };
    if (patch.audio || patch.sub) this.opts.rememberTracks(c.item.SeriesId, patch);
  }

  // ---------- Fullscreen ----------

  private enterFullscreenSoon() {
    if (this.opts.setFullScreen) return this.opts.setFullScreen(true);
    // The host isn't on screen yet; the root element is, and the player fills it.
    document.documentElement.requestFullscreen?.().catch(() => undefined);
  }

  private toggleFullscreen() {
    if (this.opts.setFullScreen) return this.opts.setFullScreen(!this.state.fullscreen);
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
      return;
    }
    const el = this.host as (HTMLElement & { webkitRequestFullscreen?: () => void }) | undefined;
    const v = this.video as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | undefined;
    if (el?.requestFullscreen) el.requestFullscreen().catch(() => undefined);
    else if (el?.webkitRequestFullscreen) el.webkitRequestFullscreen();
    // iPhone Safari only lets the video itself go fullscreen (with its own controls).
    else v?.webkitEnterFullscreen?.();
  }

  /** The window goes to another size in one movement and will be that large there; null once it's over. */
  goes(to: { width: number; height: number } | null) {
    this.upscaler?.goes(to);
  }

  /** The window is in full screen now, or isn't. */
  setFullscreen(on: boolean) {
    if (on !== this.state.fullscreen) this.pushState({ fullscreen: on });
  }
  /** Called by the host on fullscreenchange. */
  pageFullscreen() {
    if (!this.opts.setFullScreen) this.setFullscreen(!!document.fullscreenElement);
  }

  // ---------- Skipping (electron/segments.ts) and the next episode ----------

  private segmentNow(c: Current) {
    return segmentAt(this.state.position, this.state.duration, c.segments, c.skip, !!c.next, c.skipped);
  }

  private updatePrompt() {
    const c = this.cur;
    let prompt: OverlayState['prompt'];
    if (c?.started) {
      const act = this.segmentNow(c);
      if (act.kind === 'auto') {
        c.skipped.add(segmentKey(act.seg));
        if (this.video) this.video.currentTime = act.seg.end;
        this.notice(skippedLabel(act.seg.type));
      } else if (act.kind === 'auto-next' && !c.stay) {
        c.skipped.add(segmentKey(act.seg));
        void this.playNext();
      } else if (act.kind === 'button') prompt = { kind: 'skip', label: skipLabel(act.seg.type) };
      else if (act.kind === 'next' && c.next && !c.stay) {
        const n = c.next;
        prompt = {
          kind: 'next',
          title: n.Name || '',
          code: n.ParentIndexNumber != null && n.IndexNumber != null ? `S${n.ParentIndexNumber} · E${n.IndexNumber}` : '',
          image: n.ImageTags?.Primary ? `${c.req.session.server}/Items/${n.Id}/Images/Primary?maxWidth=480&tag=${n.ImageTags.Primary}` : undefined,
          auto: this.autoplaysNext(),
        };
      }
    }
    if (JSON.stringify(prompt) !== JSON.stringify(this.state.prompt)) this.pushState({ prompt });
  }

  /** Shortly before the end the next episode is made ready, so it begins at once. */
  private lookAhead(c: Current) {
    if (this.cur !== c || !c.next || c.stay || !nearNext(this.state) || performance.now() - (c.looked ?? -Infinity) < NEXT_AGAIN_MS) return;
    c.looked = performance.now();
    void this.prepare(following(c));
  }

  private async playNext() {
    const c = this.cur;
    if (!c?.next) return;
    const next = c.next;
    try {
      await this.play(following(c));
    } catch (e: any) {
      if (!(e instanceof Superseded)) this.fail(e?.message || String(e), next.Id);
    }
  }

  // ---------- Stats (I key) ----------

  private toggleStats() {
    if (this.statsTimer) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = undefined;
      this.pushState({ stats: undefined });
      return;
    }
    const tick = () => this.pushState({ stats: this.statsLines() });
    tick();
    this.statsTimer = window.setInterval(tick, 1000);
  }

  private statsLines(): string[] {
    const v = this.video;
    const c = this.cur;
    if (!v || !c) return [];
    const q = v.getVideoPlaybackQuality?.();
    const src = c.source || {};
    const vs = (src.MediaStreams || []).find((x: any) => x.Type === 'Video');
    const as = (src.MediaStreams || []).find((x: any) => x.Type === 'Audio' && x.Index === c.audioIndex);
    const ahead = Math.max(0, (this.bufferedTo(v) ?? v.currentTime) - v.currentTime);
    return [
      `Playback: ${this.howLine(c)}${c.burnedIn ? ', subtitles burned in' : ''}`,
      `Picture: ${pictureLine(v.videoWidth ? `${v.videoWidth}×${v.videoHeight}` : undefined, vs, c.method !== 'DirectPlay' && !this.onlySound(c))}`,
      `Audio: ${as ? soundLine(as) : c.audioIndex === NO_SOUND ? 'None' : 'Default'}`,
      `File: ${fileLine(src)}`,
      `Buffered ahead: ${ahead.toFixed(1)} s`,
      q ? `Dropped frames: ${q.droppedVideoFrames} of ${q.totalVideoFrames}` : '',
      `Upscaling: ${this.upscalingLine()}`,
      `Picture mode: ${pictureModeLine(this.pictureModeState())}`,
    ].filter(Boolean);
  }

  private howLine(c: Current): string {
    if (c.method === 'DirectPlay') return `${c.playingLocal ? 'The downloaded file' : 'Direct (the original file)'}${this.own ? ', its sound decoded by Marquee' : ''}`;
    if (c.limit) return convertedTo(c.limit);
    return this.onlySound(c) ? 'Sound converted by the server, picture as it is' : 'Converted by the server';
  }

  /** Whether the server leaves the picture as it is. It says in the stream's address what this player couldn't take. */
  private onlySound(c: Current): boolean {
    const why = new URLSearchParams(String(c.source?.TranscodingUrl || '').split('?')[1]).get('TranscodeReasons') || '';
    const reasons = why.split(',').filter(Boolean);
    return !c.limit && !c.forceTranscode && !c.burnedIn && !!reasons.length && reasons.every((r) => /^(Audio|SecondaryAudio|Container)/.test(r));
  }

  private upscalingLine(): string {
    const u = this.upscalingState();
    if (!u.on) return 'Off';
    if (u.blocked === 'hdr') return 'Not used for HDR video';
    if (u.blocked) return 'Not available for this video';
    return u.active ? `AMD FSR 1, ${u.active.from.join('×')} → ${u.active.to.join('×')}` : 'Not needed at this size';
  }

  // ---------- Media Session (system media keys, lock screen) ----------

  private setMediaSession(c: Current) {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const it = c.item;
    const s = c.req.session;
    const art =
      it.Type === 'Episode' && it.SeriesId && it.SeriesPrimaryImageTag
        ? `${s.server}/Items/${it.SeriesId}/Images/Primary?maxWidth=512&tag=${it.SeriesPrimaryImageTag}`
        : it.ImageTags?.Primary
          ? `${s.server}/Items/${it.Id}/Images/Primary?maxWidth=512&tag=${it.ImageTags.Primary}`
          : undefined;
    try {
      ms.metadata = new MediaMetadata({ title: this.state.title, artist: this.state.subtitle || '', artwork: art ? [{ src: art }] : [] });
    } catch {
      /* MediaMetadata missing */
    }
    this.onMediaKey('play', () => this.setPaused(false));
    this.onMediaKey('pause', () => this.setPaused(true));
    this.onMediaKey('seekbackward', (d) => this.command({ type: 'seek-rel', by: -(d.seekOffset || 10) }));
    this.onMediaKey('seekforward', (d) => this.command({ type: 'seek-rel', by: d.seekOffset || 10 }));
    this.onMediaKey('seekto', (d) => d.seekTime != null && this.command({ type: 'seek', to: d.seekTime }));
    this.onMediaKey('nexttrack', c.next ? () => this.command({ type: 'next' }) : null);
    this.onMediaKey('stop', () => this.command({ type: 'stop' }));
  }

  private onMediaKey(action: MediaSessionAction, run: MediaSessionActionHandler | null) {
    try {
      navigator.mediaSession.setActionHandler(action, run);
    } catch {
      /* action not supported here */
    }
  }

  private clearMediaSession() {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = null;
    navigator.mediaSession.playbackState = 'none';
    for (const a of MEDIA_ACTIONS) this.onMediaKey(a, null);
  }

  private setPositionState(v: HTMLVideoElement) {
    const d = this.duration(v);
    if (!('mediaSession' in navigator) || !(d > 0)) return;
    try {
      navigator.mediaSession.setPositionState({ duration: d, position: Math.min(v.currentTime, d), playbackRate: v.playbackRate || 1 });
    } catch {
      /* ignore */
    }
  }
}

// ---------- Helpers ----------

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Whether the picture at `t` is here already. */
const isLoaded = (v: HTMLVideoElement, t: number) => Array.from({ length: v.buffered.length }, (_, i) => i).some((i) => v.buffered.start(i) <= t && t < v.buffered.end(i));

function bufferedEnd(v: HTMLVideoElement) {
  const t = v.currentTime;
  for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= t + 0.5 && v.buffered.end(i) >= t) return v.buffered.end(i);
  return undefined;
}

/** The sound tracks inside the file, in its order. */
const soundsIn = (source: any): any[] => (source?.MediaStreams || []).filter((x: any) => x.Type === 'Audio' && !x.IsExternal);
/** The chosen one, when it's inside the file. */
const soundOf = (c: Current) => soundsIn(c.source).find((x) => x.Index === c.audioIndex);
/** Whether this player can decode a sound track of a file. */
const hears = (x: any) => !x?.Codec || browserProfile(false).DirectPlayProfiles.some((p) => p.AudioCodec.split(',').includes(String(x.Codec).toLowerCase()));
/** Whether the chosen one is decoded here, not by the browser. */
const ownIn = (c: Current) => !c.notOwn && !hears(soundOf(c)) && ownsSound(c.source, soundOf(c));
/** The file opened, but its picture isn't one this player can show: it would play as sound over black. */
const lacksPicture = (c: Current, v: HTMLVideoElement) => !v.videoWidth && (c.source?.MediaStreams || []).some((x: any) => x.Type === 'Video');

/** Why the <video> failed, in words. `where`: "browser" or "player". */
function mediaError(v: HTMLVideoElement, where: string) {
  const code = v.error?.code;
  if (code === MediaError.MEDIA_ERR_NETWORK) return unreachable('The connection to the server was lost.');
  if (code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) return new Error(`This ${where} can’t play this video’s format.`);
  if (code === MediaError.MEDIA_ERR_DECODE) return new Error(`This ${where} couldn’t decode the video.`);
  return new Error('The video stopped playing.');
}

/** `done` resolves once the video's length and size are known. `fail` ends the wait for hls.js, which reports its errors itself. */
function opened(video: HTMLVideoElement, where = 'browser') {
  let fail!: (e: Error) => void;
  const done = new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener('loadedmetadata', ok);
      video.removeEventListener('error', bad);
    };
    const ok = () => (cleanup(), resolve());
    fail = (e) => (cleanup(), reject(e));
    const bad = () => fail(mediaError(video, where));
    video.addEventListener('loadedmetadata', ok);
    video.addEventListener('error', bad);
  });
  done.catch(() => undefined); // nobody may be waiting any more
  return { done, fail };
}

/** Whether the server lets the page read its video (CORS), asked with a request for one byte. */
const corsOk = (url: string): Promise<boolean> =>
  fetch(url, { headers: { Range: 'bytes=0-0' }, signal: AbortSignal.timeout(5000), cache: 'no-store' }).then(
    (r) => (void r.body?.cancel().catch(() => undefined), r.ok),
    () => false,
  );

/** Resolves when the video is showing a picture (or after a moment, where the browser can't say). */
function firstPicture(v: HTMLVideoElement) {
  return new Promise<void>((resolve) => {
    const t = window.setTimeout(resolve, 700);
    v.requestVideoFrameCallback?.(() => {
      window.clearTimeout(t);
      resolve();
    });
  });
}

function withTimeout<T>(p: Promise<T>, ms: number, message: string) {
  return new Promise<T>((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error(message)), ms);
    p.then(
      (v) => (window.clearTimeout(t), resolve(v)),
      (e) => (window.clearTimeout(t), reject(e)),
    );
  });
}

/** Audio and subtitle tracks for the settings sheet. */
const tracksOf = (c: Current) => sourceTracks(c.source, c.audioIndex, c.subtitleIndex);

/** What the server is told this player can take (Jellyfin's DeviceProfile). */
interface Profile {
  DirectPlayProfiles: { Container: string; Type: 'Video'; VideoCodec: string; AudioCodec: string }[];
  [part: string]: unknown;
}
const profiles = new Map<boolean, Profile>();

/** Sound Chromium takes from MKV files (and PCM from MOV) though it has no name for canPlayType to say so. */
const PCM = ['pcm_s16le', 'pcm_s24le', 'pcm_f32le'];

/**
 * Which kinds of HDR the server may send as they are, per codec (Jellyfin's VideoRangeType), after
 * Jellyfin's own web app. Desktop browsers and Safari show HDR10 and HLG (tone-mapped on a standard
 * screen); Chrome on a phone and Firefox off the Mac don't, so there HDR is converted. Dolby Vision
 * with an HDR10, HLG or SDR base layer plays that layer. Profile 5 has no such layer: decoded as
 * plain HEVC it comes out green and purple, so it's sent as it is only where the browser decodes
 * Dolby Vision itself (Safari on Apple devices) and converted everywhere else.
 */
function videoRanges(can: (type: string) => boolean, ua: string, chromium: boolean) {
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const safari = /Safari\//.test(ua) && !/Chrome\/|Chromium\//.test(ua);
  const firefoxMac = /Firefox\//.test(ua) && /Macintosh/.test(ua);
  const hdr =
    safari || (chromium && !mobile) || firefoxMac || (typeof matchMedia === 'function' && matchMedia('(video-dynamic-range: high)').matches);
  const hdrTypes = hdr ? ['HDR10', 'HDR10Plus', 'HLG'] : [];
  const dvBase = ['DOVIWithSDR', ...(hdr ? ['DOVIWithHDR10', 'DOVIWithHDR10Plus', 'DOVIWithHLG', 'DOVIWithEL', 'DOVIWithELHDR10Plus'] : [])];
  const dvProfile5 = can('video/mp4; codecs="dvh1.05.06"') ? ['DOVI'] : [];
  return {
    h264: ['SDR', 'DOVIWithSDR'],
    hevc: ['SDR', ...hdrTypes, ...dvBase, ...dvProfile5],
    av1: ['SDR', ...hdrTypes, ...dvBase],
    vp9: ['SDR', ...hdrTypes],
  };
}

/**
 * What this browser can play, in Jellyfin's DeviceProfile shape, so the server
 * sends files as they are when it can and converts them (HLS, H.264 + AAC) when it can't.
 * `own`: with the sound that's decoded here (web/sound).
 */
function browserProfile(own = true): Profile {
  const known = profiles.get(own);
  if (known) return known;
  const v = document.createElement('video');
  const can = (type: string) => v.canPlayType(type) !== '';
  const ua = navigator.userAgent;
  const chromium = /Chrome\//.test(ua) && !/Edge\//.test(ua);
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);

  const mp4Video = [
    can('video/mp4; codecs="avc1.640029"') && 'h264',
    (can('video/mp4; codecs="hvc1.1.6.L120.90"') || can('video/mp4; codecs="hev1.1.6.L120.90"')) && 'hevc',
    can('video/mp4; codecs="av01.0.08M.08"') && 'av1',
    can('video/mp4; codecs="vp09.00.10.08"') && 'vp9',
  ].filter(Boolean) as string[];
  const audio = [
    can('audio/mp4; codecs="mp4a.40.2"') && 'aac',
    can('audio/mpeg') && 'mp3',
    (can('audio/mp4; codecs="opus"') || can('audio/ogg; codecs="opus"')) && 'opus',
    (can('audio/flac') || can('audio/mp4; codecs="flac"')) && 'flac',
    can('audio/mp4; codecs="ac-3"') && 'ac3',
    can('audio/mp4; codecs="ec-3"') && 'eac3',
    can('audio/mp4; codecs="alac"') && 'alac',
  ].filter(Boolean) as string[];
  const webmVideo = [can('video/webm; codecs="vp8"') && 'vp8', can('video/webm; codecs="vp9"') && 'vp9', can('video/webm; codecs="av01.0.08M.08"') && 'av1'].filter(
    Boolean,
  ) as string[];
  const webmAudio = [can('audio/webm; codecs="vorbis"') && 'vorbis', can('audio/webm; codecs="opus"') && 'opus'].filter(Boolean) as string[];
  // Chromium browsers (and newer Firefox) open Matroska files with the codecs above.
  const mkv = can('video/x-matroska') || chromium;

  const more = own ? ownCodecs.filter((a) => !audio.includes(a)) : [];

  const direct: Profile['DirectPlayProfiles'] = [];
  if (mp4Video.length)
    direct.push({ Container: 'mp4,m4v,mov', Type: 'Video', VideoCodec: mp4Video.join(','), AudioCodec: [...audio, ...(chromium ? PCM : []), ...more].join(',') });
  if (webmVideo.length) direct.push({ Container: 'webm', Type: 'Video', VideoCodec: webmVideo.join(','), AudioCodec: webmAudio.join(',') });
  if (mkv && mp4Video.length)
    direct.push({
      Container: 'mkv',
      Type: 'Video',
      VideoCodec: mp4Video.join(','),
      AudioCodec: [...audio.filter((a) => a !== 'alac'), ...(chromium ? ['vorbis', ...PCM] : []), ...more].join(','),
    });

  // What the converted stream may carry as it is. MPEG-TS only takes H.264; fragmented MP4 also takes
  // the newer codecs, so a 4K HEVC film whose sound this browser can't play keeps its picture and
  // only the sound is converted. The server picks the profile that lets it copy the video.
  const mse = (type: string) => (typeof MediaSource !== 'undefined' ? MediaSource.isTypeSupported(type) : can(type));
  const hlsVideo = [
    // First, because it's what the server converts to when it can't copy.
    'h264',
    mse('video/mp4; codecs="hvc1.1.6.L120.90"') && 'hevc',
    mse('video/mp4; codecs="av01.0.08M.08"') && 'av1',
    mse('video/mp4; codecs="vp09.00.10.08"') && 'vp9',
  ].filter(Boolean) as string[];
  const hlsAudio = [
    'aac',
    mse('audio/mp4; codecs="ac-3"') && 'ac3',
    mse('audio/mp4; codecs="ec-3"') && 'eac3',
    mse('audio/mp4; codecs="flac"') && 'flac',
    mse('audio/mp4; codecs="opus"') && 'opus',
  ].filter(Boolean) as string[];
  const hls = { Type: 'Video', Context: 'Streaming', Protocol: 'hls', MaxAudioChannels: '6', MinSegments: '1', BreakOnNonKeyFrames: true };

  const textSubs = ['srt', 'subrip', 'ass', 'ssa', 'vtt', 'webvtt', 'smi', 'ttml', 'mov_text', 'sub'];
  const ranges = videoRanges(can, ua, chromium);
  const rangeIs = (types: string[]) => ({ Condition: 'EqualsAny', Property: 'VideoRangeType', Value: types.join('|'), IsRequired: false });
  const profile: Profile = {
    Name: 'Marquee (browser)',
    MaxStreamingBitrate: MAX_BITRATE,
    MaxStaticBitrate: MAX_BITRATE,
    DirectPlayProfiles: direct,
    TranscodingProfiles: [
      { ...hls, Container: 'ts', VideoCodec: 'h264', AudioCodec: ['aac', 'mp3', audio.includes('ac3') && 'ac3'].filter(Boolean).join(',') },
      ...(hlsVideo.length > 1 ? [{ ...hls, Container: 'mp4', VideoCodec: hlsVideo.join(','), AudioCodec: hlsAudio.join(',') }] : []),
    ],
    ContainerProfiles: [],
    CodecProfiles: [
      // 10-bit H.264 (many anime releases) only plays in Chromium on a computer: phones don't decode it, and Safari says it does.
      {
        Type: 'Video',
        Codec: 'h264',
        Conditions: [
          { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: chromium && !mobile && can('video/mp4; codecs="avc1.6e0033"') ? '10' : '8', IsRequired: false },
          rangeIs(ranges.h264),
        ],
      },
      { Type: 'Video', Codec: 'hevc', Conditions: [rangeIs(ranges.hevc)] },
      { Type: 'Video', Codec: 'av1', Conditions: [rangeIs(ranges.av1)] },
      { Type: 'Video', Codec: 'vp9', Conditions: [rangeIs(ranges.vp9)] },
    ],
    // Text subtitles come as WebVTT beside the video; picture subtitles get burned in when chosen.
    SubtitleProfiles: textSubs.map((Format) => ({ Format, Method: 'External' })),
    ResponseProfiles: [],
  };
  profiles.set(own, profile);
  return profile;
}
