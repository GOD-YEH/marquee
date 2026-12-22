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
// Differences a browser forces:
// - Switching audio, or turning on a picture-based subtitle (PGS, VobSub),
//   restarts the stream at the same moment, because the server has to remux
//   or burn the subtitle in. Text subtitles switch instantly.
// - Text subtitles are fetched as WebVTT and drawn by the page (see
//   Subtitles in PlayerHost.tsx), so size, colour, outline, position and delay
//   all work, and they lift above the controls like on desktop.
// - Volume tops out at 100%, and a few mpv-only settings are hidden.
import { authHeader } from '../api/jellyfin';
import { fetchJson, REQUEST_TIMEOUT_MS } from '../../electron/http';
import { PLAYER_DEFAULTS, REMEMBERED_PROPS } from '../../electron/types';
import type { LocalMedia, OverlayCommand, OverlayState, PictureMode, PictureModeState, PlayRequest, PlayerEvent, PlayerProp, PlayerProps, Session, TrackInfo, UpscalingState } from '../../electron/types';
// HDR video: a canvas can only show it in standard range, so it isn't upscaled or given a picture mode.
import { blankState as sharedBlankState, isHdr, TICKS, titles, trickplayFor } from '../../electron/playerInfo';
import { audioChoice, pickAudio, pickSub, subChoice, type AudioChoice, type SubChoice, type TrackMemory } from '../../electron/tracks';
import { parseAssText, parseVtt, type Cue } from './vtt';
import { segmentAt, segmentKey, segmentsFrom, skipLabel, skippedLabel, type Segment, type SkipPrefs } from '../../electron/segments';
import { Upscaler, type UpscaleStatus, type UpscaleView } from './upscaler';

/** mpv settings a browser can't do; the settings sheet hides them. */
const UNSUPPORTED: PlayerProp[] = ['audio-delay', 'deband', 'deinterlace', 'gamma', 'video-aspect-override'];

/** The controls' state before a video has loaded, with what a browser can't do. */
const blankState = () => sharedBlankState({ unsupported: UNSUPPORTED, maxVolume: 100 });

/** Ceiling for what the server may send, in bits per second. High enough that it never limits a home network. */
const MAX_BITRATE = 120_000_000;

/** Styled subtitle formats drawn by libass (PlayerHost's AssSubtitles) with their own fonts and placement. */
const ASS_SUBS = new Set(['ass', 'ssa']);
/** Attachments that are fonts, by codec, MIME type or file name (MKVs label them inconsistently). */
const isFontAttachment = (a: any) => /ttf|otf|woff|truetype|opentype|font/i.test(`${a?.Codec} ${a?.MimeType} ${a?.FileName}`);

/** An ASS/SSA subtitle as the file has it, and the addresses of the fonts attached to the video. */
export interface AssTrack {
  content: string;
  fonts: string[];
}

/** Subtitle formats that are pictures, not text: the server has to burn them into the video for a browser. */
const IMAGE_SUBS = new Set(['pgs', 'pgssub', 'hdmv_pgs_subtitle', 'dvdsub', 'dvd_subtitle', 'dvbsub', 'dvb_subtitle', 'vobsub', 'xsub']);
const isImageSub = (codec?: string) => IMAGE_SUBS.has((codec || '').toLowerCase());

/** How long a downloaded title waits for the server's fresh details before playing with the saved ones. */
const LOCAL_DETAILS_MS = 4_000;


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
  started: boolean;
  /** Direct play failed once already; the server converts from now on. */
  forceTranscode: boolean;
  /** Whether the playing stream has a subtitle burned into the picture. */
  burnedIn: boolean;
  /** The downloaded copy on this computer (Mac app), played instead of the server's. */
  local?: LocalMedia;
  /** Whether the downloaded file is what's playing (not the server's stream). */
  playingLocal?: boolean;
}

export interface EngineOptions {
  /**
   * The app adds the sign-in header to the page's own requests to the server (the Mac app does,
   * from its main process), so video, thumbnail and font addresses carry no token.
   */
  signsRequests?: boolean;
  deviceId: () => string;
  fullscreen: () => boolean;
  prefs: () => Partial<PlayerProps>;
  savePref: (prop: PlayerProp, value: unknown) => void;
  trackMemory: (seriesId: string) => TrackMemory | undefined;
  rememberTracks: (seriesId: string, patch: { audio?: AudioChoice; sub?: SubChoice }) => void;
  volume: () => { volume: number; muted: boolean };
  saveVolume: (v: { volume: number; muted: boolean }) => void;
  /** The playing picture's size once known, and null when the player closes (the Mac app fits its window to it). */
  videoSize?: (size: { width: number; height: number } | null) => void;
  /** Whether to upscale videos smaller than the screen (default on), and saving the choice. */
  upscaling?: () => boolean;
  saveUpscaling?: (on: boolean) => void;
  /** Picture mode (Standard unless changed), and saving the choice. */
  pictureMode?: () => PictureMode;
  savePictureMode?: (mode: PictureMode) => void;
  /** What to do in intros, credits and the rest (Settings > Player). */
  skipPrefs?: () => SkipPrefs;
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
  /** The text subtitle cues of the chosen track (empty when off, burned in, or drawn by libass). */
  cues: Cue[] = [];
  /** The chosen track when it's ASS/SSA shown as styled, for libass to draw; null otherwise. */
  ass: AssTrack | null = null;
  /** How far subtitles are lifted to clear the controls, in % of the player's height. */
  subLift = 0;

  private state: OverlayState = blankState();
  private cur?: Current;
  private video?: HTMLVideoElement;
  private host?: HTMLElement;
  private hls?: HlsLike;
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
  private upscaler?: Upscaler;
  private upscaleStatus: UpscaleStatus = null;
  /** Why the playing video can't be drawn on the canvas (upscaled or given a picture mode), if it can't. */
  private canvasBlocked?: UpscalingState['blocked'];
  /** Servers known to let the page read their video's frames (CORS), which upscaling needs. */
  private corsServers = new Set<string>();
  /** Bumped on every load and stop, so an older load that finishes late is ignored. */
  private loadSeq = 0;
  private recoveredOnce = false;

  constructor(private opts: EngineOptions) {
    // Closing the tab mid-video still saves where you were.
    window.addEventListener('pagehide', () => {
      if (this.cur?.started) this.report('/Sessions/Playing/Stopped', this.progressBody(), true);
    });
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
  attach(host: HTMLElement, video: HTMLVideoElement, canvas?: HTMLCanvasElement) {
    this.host = host;
    this.video = video;
    this.canvas = canvas;
    this.wireVideo(video);
    this.applyPictureProps();
    for (const w of this.waiters.splice(0)) w(video);
  }

  detach(video: HTMLVideoElement) {
    if (this.video === video) {
      this.disposeUpscaler();
      this.video = undefined;
      this.host = undefined;
      this.canvas = undefined;
    }
  }

  private videoReady(): Promise<HTMLVideoElement> {
    return this.video ? Promise.resolve(this.video) : new Promise((r) => this.waiters.push(r));
  }

  // ---------- Jellyfin HTTP ----------

  private async api(s: Session, path: string, init: RequestInit = {}): Promise<any> {
    return fetchJson(
      s.server + path,
      { ...init, headers: { Authorization: authHeader(s.token), 'Content-Type': 'application/json', ...(init.headers || {}) } },
      (status) => (status === 401 ? 'You were signed out by the server.' : `Server returned HTTP ${status}`),
    );
  }

  private report(path: string, body: Record<string, unknown>, keepalive = false) {
    const c = this.cur;
    if (!c) return Promise.resolve();
    // A downloaded title remembers where it was left, and whether the server heard (it's sent later if not).
    const keep = (synced: boolean) => {
      if (c.local && typeof body.PositionTicks === 'number') this.opts.savePosition?.(c.item.Id, body.PositionTicks, synced);
    };
    return this.api(c.req.session, path, { method: 'POST', body: JSON.stringify(body), keepalive }).then(
      () => keep(true),
      () => keep(false),
    );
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
      AudioStreamIndex: c.audioIndex,
      SubtitleStreamIndex: c.subtitleIndex ?? -1,
      ...extra,
    };
  }

  // ---------- Playing ----------

  async play(req: PlayRequest): Promise<void> {
    // A browser only allows fullscreen straight after a click, so ask before any waiting.
    if (this.opts.fullscreen() && !document.fullscreenElement) this.enterFullscreenSoon();
    if (this.cur?.started) await this.reportStopped();
    const s = req.session;
    // A downloaded title plays from this computer, with or without the server.
    const local = (await this.opts.local?.(req.itemId).catch(() => null)) ?? undefined;
    const item = local ? await this.localDetails(s, local) : await this.getItem(s, req.itemId);
    const guess = local
      ? (item.MediaSources || []).find((m: any) => m.Id === local.entry.sourceId) || item.MediaSources?.[0]
      : (item.MediaSources || []).find((m: any) => m.Id === req.mediaSourceId) || item.MediaSources?.[0];
    const streams: any[] = guess?.MediaStreams || [];
    const memory = item.Type === 'Episode' && item.SeriesId ? this.opts.trackMemory(item.SeriesId) : undefined;

    const c: Current = {
      req,
      item,
      source: guess,
      method: 'DirectPlay',
      audioIndex: req.audioIndex ?? pickAudio(streams, memory?.audio) ?? guess?.DefaultAudioStreamIndex,
      subtitleIndex: req.subtitleIndex ?? pickSub(streams, memory?.sub) ?? guess?.DefaultSubtitleStreamIndex ?? -1,
      started: false,
      segments: [],
      skip: this.opts.skipPrefs?.() ?? {},
      skipped: new Set(),
      forceTranscode: false,
      burnedIn: false,
      local,
    };
    this.cur = c;
    this.cues = [];
    this.ass = null;

    const { title, subtitle } = titles(item);
    const vol = this.opts.volume();
    this.state = {
      ...blankState(),
      volume: vol.volume,
      muted: vol.muted,
      props: { ...PLAYER_DEFAULTS, ...this.opts.prefs() } as PlayerProps,
      loading: true,
      title,
      subtitle,
      position: (req.startTicks ?? 0) / TICKS,
      duration: (item.RunTimeTicks ?? 0) / TICKS,
      chapters: chaptersOf(item),
      fullscreen: this.state.fullscreen,
    };
    this.setActive(true);
    this.pushState({});
    this.loadExtras(c);

    await this.load(c, (req.startTicks ?? 0) / TICKS);
    if (this.cur !== c) return;

    c.started = true;
    // Tracks picked by hand on the detail page become the show's choice.
    if (req.remember) this.rememberTracks(c, req.remember);
    await this.report('/Sessions/Playing', this.progressBody());
    window.clearInterval(this.progressTimer);
    this.progressTimer = window.setInterval(() => {
      if (this.cur?.started) this.report('/Sessions/Playing/Progress', this.progressBody({ EventName: 'TimeUpdate' }));
    }, 10_000);
    this.setMediaSession(c);
    this.emit({ type: 'started', itemId: item.Id, title });
  }

  /** The server's details for a downloaded title when it answers soon, else the ones saved with it. */
  private async localDetails(s: Session, local: LocalMedia): Promise<any> {
    const fields = 'Chapters,Trickplay';
    try {
      const fresh = await this.api(s, `/Items/${local.entry.itemId}?userId=${s.userId}&fields=${fields}`, { signal: AbortSignal.timeout(LOCAL_DETAILS_MS) });
      // The file's streams are the downloaded file's, whatever the server has now.
      return { ...fresh, MediaSources: local.entry.item.MediaSources };
    } catch {
      return local.entry.item;
    }
  }

  /**
   * Plays the downloaded file. A browser engine can't open every file (some codecs, some MKVs): then
   * the server's stream plays instead when it answers, and otherwise it says so.
   */
  private async loadLocal(c: Current, at: number, seq: number): Promise<void> {
    const local = c.local!;
    c.method = 'DirectPlay';
    c.playSessionId = undefined;
    c.burnedIn = false;
    c.playingLocal = true;
    this.canvasBlocked = isHdr(c.source) ? 'hdr' : undefined;
    this.pushState({ upscaling: this.upscalingState(), pictureMode: this.pictureModeState(), loading: true, tracks: tracksOf(c), trickplay: undefined });

    const video = await this.videoReady();
    if (seq !== this.loadSeq) return;
    this.teardownStream(video);
    this.recoveredOnce = false;
    const ready = new Promise<void>((resolve, reject) => {
      const ok = () => (cleanup(), resolve());
      const bad = () => (cleanup(), reject(mediaError(video)));
      const cleanup = () => {
        video.removeEventListener('loadedmetadata', ok);
        video.removeEventListener('error', bad);
      };
      video.addEventListener('loadedmetadata', ok);
      video.addEventListener('error', bad);
    });
    // The app serves its files to the page with CORS allowed, so upscaling can read the frames.
    if (this.wantsCanvas() && !this.canvasBlocked) video.crossOrigin = 'anonymous';
    else video.removeAttribute('crossorigin');
    video.src = local.url;
    try {
      await withTimeout(ready, 20_000, "The downloaded file didn't open.");
    } catch {
      if (seq !== this.loadSeq) return;
      c.playingLocal = false;
      // Stream it from the server instead, the way it plays when it isn't downloaded.
      c.local = { ...local, url: '' };
      try {
        return await this.load(c, at);
      } catch (e: any) {
        if (typeof e?.status === 'number') throw e;
        throw new Error("Marquee's player can't open this downloaded file. It plays from the server when you're connected.");
      }
    }
    if (seq !== this.loadSeq) return;
    if (at > 0) video.currentTime = at;
    this.applyPictureProps();
    video.volume = Math.min(1, this.state.volume / 100);
    video.muted = this.state.muted;
    video.playbackRate = this.state.props.speed || 1;
    await this.loadSubtitles(c);
    try {
      await video.play();
    } catch {
      this.pushState({ paused: true });
    }
    this.pushState({ loading: false, tracks: tracksOf(c), duration: this.duration(video) });
    this.syncUpscaler();
  }

  private async getItem(s: Session, id: string) {
    const fields = 'Chapters,Trickplay,MediaSources,MediaStreams';
    try {
      return await this.api(s, `/Items/${id}?userId=${s.userId}&fields=${fields}`);
    } catch (e: any) {
      if (e?.status === 401) throw e;
      return await this.api(s, `/Users/${s.userId}/Items/${id}`);
    }
  }

  /**
   * Ask the server how to play the item with the current track choices, and start the stream at `at` seconds.
   * Used to start, and again to switch audio, burn in a picture subtitle or fall back to converting.
   */
  private async load(c: Current, at: number): Promise<void> {
    const seq = ++this.loadSeq;
    const s = c.req.session;
    const defaultAudio = c.source?.DefaultAudioStreamIndex ?? (c.source?.MediaStreams || []).find((x: any) => x.Type === 'Audio')?.Index;
    // A browser can't switch audio tracks inside a file, so another track means the server remuxes it.
    const otherAudio = c.audioIndex != null && defaultAudio != null && c.audioIndex !== defaultAudio;
    // A download plays from this computer, unless it needs the server (another audio track, a file
    // the browser engine couldn't open, or a failure mid-video).
    if (c.local?.url && !c.forceTranscode && !otherAudio) return this.loadLocal(c, at, seq);
    let info: any;
    try {
      info = await this.askServer(c, s, otherAudio);
    } catch (e) {
      // Without the server a download still plays, with the file's main audio track.
      if (c.local?.url && otherAudio && !c.forceTranscode) {
        c.audioIndex = defaultAudio;
        this.emitError('Without a connection, downloads play their main audio track.');
        return this.loadLocal(c, at, seq);
      }
      throw e;
    }
    c.playingLocal = false;
    if (seq !== this.loadSeq || this.cur !== c) return;
    return this.loadStream(c, at, seq, info, otherAudio);
  }

  private askServer(c: Current, s: Session, otherAudio: boolean): Promise<any> {
    return this.api(s, `/Items/${c.item.Id}/PlaybackInfo?userId=${s.userId}`, {
      method: 'POST',
      body: JSON.stringify({
        UserId: s.userId,
        MediaSourceId: c.req.mediaSourceId ?? c.source?.Id,
        AudioStreamIndex: c.audioIndex,
        SubtitleStreamIndex: c.subtitleIndex ?? -1,
        StartTimeTicks: 0,
        IsPlayback: true,
        AutoOpenLiveStream: true,
        EnableDirectPlay: !c.forceTranscode && !otherAudio,
        EnableDirectStream: !c.forceTranscode,
        EnableTranscoding: true,
        AllowVideoStreamCopy: !c.forceTranscode,
        AllowAudioStreamCopy: !c.forceTranscode,
        MaxStreamingBitrate: MAX_BITRATE,
        DeviceProfile: browserProfile(),
      }),
    });
  }

  private async loadStream(c: Current, at: number, seq: number, info: any, otherAudio: boolean): Promise<void> {
    const s = c.req.session;
    const sources: any[] = info?.MediaSources || [];
    const source = sources.find((m) => m.Id === (c.req.mediaSourceId ?? c.source?.Id)) || sources[0];
    if (!source) throw new Error('This video has nothing this browser can play.');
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
      url = this.signed(
        `${s.server}/Videos/${c.item.Id}/stream?static=true&mediaSourceId=${encodeURIComponent(source.Id)}` +
          `&deviceId=${encodeURIComponent(this.opts.deviceId())}` +
          (info?.PlaySessionId ? `&playSessionId=${encodeURIComponent(info.PlaySessionId)}` : ''),
        s.token,
      );
    } else {
      throw new Error("Your server can't convert this video for the browser. Check its transcoding settings.");
    }

    this.canvasBlocked = isHdr(source) ? 'hdr' : undefined;
    const tp = trickplayFor(c.item, c.source.Id);
    this.pushState({
      upscaling: this.upscalingState(),
      pictureMode: this.pictureModeState(),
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
    this.recoveredOnce = false;

    const ready = new Promise<void>((resolve, reject) => {
      const ok = () => (cleanup(), resolve());
      const bad = () => (cleanup(), reject(mediaError(video)));
      const cleanup = () => {
        video.removeEventListener('loadedmetadata', ok);
        video.removeEventListener('error', bad);
      };
      video.addEventListener('loadedmetadata', ok);
      video.addEventListener('error', bad);
    });

    // Upscaling and picture modes read the video's frames, which a browser allows for another site's
    // file only when that server permits it (CORS). Jellyfin does by default; the file is asked for
    // that way then.
    video.removeAttribute('crossorigin');
    if (!hls && this.wantsCanvas() && !this.canvasBlocked) {
      if (await this.corsOk(s.server, url)) video.crossOrigin = 'anonymous';
      else this.canvasBlocked = 'unavailable';
      if (seq !== this.loadSeq) return;
    }

    if (hls) {
      // The light build: Marquee fetches text subtitles itself and asks for one audio track at a
      // time, so hls.js's subtitle, alternate-audio and DRM parts would only be dead weight.
      const { default: Hls } = await import('hls.js/light');
      if (seq !== this.loadSeq) return;
      if (Hls.isSupported()) {
        const h = new Hls({
          startPosition: at,
          maxBufferLength: 30,
          xhrSetup: (xhr) => xhr.setRequestHeader('Authorization', authHeader(s.token)),
        });
        h.on(Hls.Events.ERROR, (_e, data) => {
          if (!data.fatal || this.hls !== h) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !this.recoveredOnce) {
            this.recoveredOnce = true;
            h.recoverMediaError();
          } else if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !this.recoveredOnce) {
            this.recoveredOnce = true;
            h.startLoad();
          } else {
            this.fail(`The stream stopped (${data.details}).`);
          }
        });
        this.hls = h;
        h.loadSource(url);
        h.attachMedia(video);
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        // Safari without Media Source Extensions (older iPhones) plays HLS itself; it needs the token in the address.
        video.src = this.signed(url, s.token);
      } else {
        throw new Error("This browser can't play streamed video.");
      }
    } else {
      video.src = url;
    }

    try {
      await withTimeout(ready, 60_000, 'The server took too long to start the video.');
    } catch (e) {
      if (seq !== this.loadSeq) return;
      // The browser couldn't open the file as is: have the server convert it (Jellyfin's own web app does the same).
      if (c.method === 'DirectPlay' && !c.forceTranscode) {
        c.forceTranscode = true;
        return this.load(c, at);
      }
      throw e;
    }
    if (seq !== this.loadSeq) return;
    if (!this.hls && at > 0) video.currentTime = at;
    this.applyPictureProps();
    video.volume = Math.min(1, this.state.volume / 100);
    video.muted = this.state.muted;
    video.playbackRate = this.state.props.speed || 1;
    await this.loadSubtitles(c);
    try {
      await video.play();
    } catch {
      // Autoplay was blocked (no recent click): show the controls paused; Play starts it.
      this.pushState({ paused: true });
    }
    this.pushState({ loading: false, tracks: tracksOf(c), duration: this.duration(video) });
    this.syncUpscaler();
  }

  /**
   * Fetches the chosen text subtitle. ASS/SSA comes as the file has it, for libass to draw with the
   * video's attached fonts, unless "Use my style" is on; everything else as WebVTT (the server
   * converts SRT and the rest), drawn with the player's subtitle settings.
   */
  private async loadSubtitles(c: Current) {
    this.cues = [];
    this.ass = null;
    const idx = c.subtitleIndex ?? -1;
    const sub = (c.source.MediaStreams || []).find((x: any) => x.Type === 'Subtitle' && x.Index === idx);
    if (!sub || isImageSub(sub.Codec)) return;
    const s = c.req.session;
    // A download's subtitles are beside it: ASS as the file has it, the rest as SRT.
    const saved = c.local?.subtitles.find((x) => x.index === idx);
    if (saved) {
      try {
        const text = await (await fetch(saved.url)).text();
        if (this.cur !== c || c.subtitleIndex !== idx) return;
        if (saved.format === 'ass' && this.state.props['sub-ass-override'] !== 'force') {
          // The fonts attached to the video come from the server, so they're there only while it answers.
          this.ass = { content: text, fonts: navigator.onLine ? this.fontUrls(c) : [] };
        } else this.cues = saved.format === 'ass' ? parseAssText(text) : parseVtt(text);
        return;
      } catch {
        // Try the server's copy.
      }
    }
    if (ASS_SUBS.has(String(sub.Codec).toLowerCase()) && this.state.props['sub-ass-override'] !== 'force') {
      try {
        const res = await fetch(`${s.server}/Videos/${c.item.Id}/${c.source.Id}/Subtitles/${idx}/0/Stream.ass`, {
          headers: { Authorization: authHeader(s.token) },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const content = await res.text();
        if (this.cur === c && c.subtitleIndex === idx) this.ass = { content, fonts: this.fontUrls(c) };
        return;
      } catch {
        // Fall through to the plain-text version, which every server can make.
      }
    }
    try {
      const res = await fetch(`${s.server}/Videos/${c.item.Id}/${c.source.Id}/Subtitles/${idx}/0/Stream.vtt`, {
        headers: { Authorization: authHeader(s.token) },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const cues = parseVtt(await res.text());
      if (this.cur === c && c.subtitleIndex === idx) this.cues = cues;
    } catch {
      if (this.cur === c) this.emitError("Couldn't load those subtitles.");
    }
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

  private async loadExtras(c: Current) {
    const s = c.req.session;
    try {
      const seg = await this.api(s, `/MediaSegments/${c.item.Id}`);
      c.segments = segmentsFrom(seg?.Items);
    } catch {
      /* server older than 10.10, or no segments */
    }
    if (c.item.Type === 'Episode' && c.item.SeriesId) {
      try {
        const eps = await this.api(s, `/Shows/${c.item.SeriesId}/Episodes?userId=${s.userId}&startItemId=${c.item.Id}&limit=2&fields=MediaSources`);
        const next = (eps?.Items || [])[1];
        if (next && next.Id !== c.item.Id) {
          c.next = next;
          if (this.cur === c) this.pushState({ hasNext: true });
        }
      } catch {
        // Offline: the next episode that's downloaded, if there is one.
        const next = await this.opts.nextDownloaded?.(c.item).catch(() => null);
        if (next && this.cur === c) {
          c.next = next;
          this.pushState({ hasNext: true });
        }
      }
    }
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
      this.updatePrompt();
      this.pushState({ bufferedTo: bufferedEnd(v) }, false);
      const now = performance.now();
      if (now - this.lastPositionPush > 1000) {
        this.lastPositionPush = now;
        this.setPositionState(v);
      }
    });
    v.addEventListener('durationchange', () => mine() && this.pushState({ duration: this.duration(v) }));
    v.addEventListener('play', () => mine() && this.onPause(false));
    v.addEventListener('pause', () => mine() && !v.ended && this.onPause(true));
    v.addEventListener('waiting', () => mine() && this.pushState({ buffering: true }));
    v.addEventListener('seeking', () => mine() && this.pushState({ buffering: true }));
    for (const ev of ['playing', 'canplay', 'seeked'])
      v.addEventListener(ev, () => mine() && this.state.buffering && this.pushState({ buffering: false }));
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
      if (c.playingLocal && c.local) {
        // The downloaded file stopped playing: carry on from the server.
        c.local = { ...c.local, url: '' };
        this.reload(this.state.position);
      } else if (c.method === 'DirectPlay' && !c.forceTranscode) {
        c.forceTranscode = true;
        this.reload(this.state.position);
      } else this.fail(mediaError(v).message);
    });
  }

  private duration(v: HTMLVideoElement) {
    return isFinite(v.duration) && v.duration > 0 ? v.duration : this.state.duration;
  }

  private onPause(paused: boolean) {
    if (paused === this.state.paused) return;
    this.pushState({ paused });
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = paused ? 'paused' : 'playing';
    if (this.cur?.started) this.report('/Sessions/Playing/Progress', this.progressBody({ EventName: paused ? 'Pause' : 'Unpause' }));
  }

  private teardownStream(v: HTMLVideoElement) {
    this.disposeUpscaler();
    this.hls?.destroy();
    this.hls = undefined;
    v.removeAttribute('src');
    v.load();
  }

  /** Restart the stream at `at` (a track change that needs the server, or a fallback). Keeps paused/playing. */
  private async reload(at: number) {
    const c = this.cur;
    if (!c) return;
    const wasPaused = this.state.paused;
    try {
      await this.load(c, at);
      if (wasPaused) this.video?.pause();
    } catch (e: any) {
      this.fail(e?.message || String(e));
    }
  }

  private async onEof() {
    await this.reportStopped();
    if (this.cur?.next) await this.playNext();
    else this.stop();
  }

  private fail(message: string) {
    this.emitError(message);
    this.stop();
  }

  private emitError(message: string) {
    this.emit({ type: 'error', message });
  }

  private async reportStopped() {
    const c = this.cur;
    if (!c?.started) return;
    c.started = false;
    window.clearInterval(this.progressTimer);
    await this.report('/Sessions/Playing/Stopped', this.progressBody());
    // Free the server's converter for this stream right away rather than when it times out.
    if (c.method === 'Transcode' && c.playSessionId)
      this.api(
        c.req.session,
        `/Videos/ActiveEncodings?deviceId=${encodeURIComponent(this.opts.deviceId())}&playSessionId=${encodeURIComponent(c.playSessionId)}`,
        { method: 'DELETE' },
      ).catch(() => undefined);
  }

  /** Close the player and go back to the app. */
  async stop() {
    this.loadSeq++;
    const was = this.cur;
    // The player closes at once and the server hears in the background: waiting for its answer
    // kept the video playing for as long as a slow server took to reply.
    const reported = this.reportStopped();
    this.cur = undefined;
    this.cues = [];
    this.ass = null;
    window.clearInterval(this.statsTimer);
    this.statsTimer = undefined;
    if (this.video) this.teardownStream(this.video);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
    }
    this.state = { ...blankState(), volume: this.state.volume, muted: this.state.muted };
    this.setActive(false);
    if (was) this.opts.videoSize?.(null);
    // Screens refresh on 'ended', so it waits until the server has the new resume point.
    await reported;
    if (was) this.emit({ type: 'ended' });
  }

  // ---------- Commands from the controls ----------

  command(c: OverlayCommand) {
    if (c.type === 'stop') return void this.stop();
    const v = this.video;
    const cur = this.cur;
    if (!v || !cur) return;
    switch (c.type) {
      case 'toggle-pause':
        if (v.paused) v.play().catch(() => undefined);
        else v.pause();
        break;
      case 'fullscreen':
        this.toggleFullscreen();
        break;
      case 'chapter': {
        const t = v.currentTime;
        const ch = this.state.chapters;
        if (c.by > 0) {
          const next = ch.find((x) => x > t + 1);
          if (next != null) v.currentTime = next;
        } else {
          const prev = [...ch].reverse().find((x) => x < t - 3);
          v.currentTime = prev ?? 0;
        }
        break;
      }
      case 'seek':
        v.currentTime = Math.max(0, Math.min(c.to, this.duration(v) || c.to));
        this.pushState({ position: c.to });
        break;
      case 'seek-rel':
        v.currentTime = Math.max(0, Math.min(v.currentTime + c.by, this.duration(v) || Infinity));
        this.pushState({ position: v.currentTime });
        break;
      case 'volume':
        v.volume = clamp(c.value, 0, 100) / 100;
        v.muted = false;
        break;
      case 'volume-rel':
        v.volume = clamp(Math.round(v.volume * 100) + c.by, 0, 100) / 100;
        if (c.by > 0) v.muted = false;
        break;
      case 'toggle-mute':
        v.muted = !v.muted;
        break;
      case 'aid':
        if (c.id !== 'no') this.setAudio(c.id);
        break;
      case 'sid':
        this.setSub(c.id === 'no' ? -1 : c.id);
        break;
      case 'cycle': {
        const list = this.state.tracks.filter((t) => t.type === c.prop);
        const ids: number[] = c.prop === 'sub' ? [-1, ...list.map((t) => t.id)] : list.map((t) => t.id);
        if (ids.length < 2) break;
        const now = c.prop === 'sub' ? (cur.subtitleIndex ?? -1) : cur.audioIndex;
        const next = ids[(ids.indexOf(now as number) + 1) % ids.length];
        if (c.prop === 'sub') this.setSub(next);
        else this.setAudio(next);
        break;
      }
      case 'skip': {
        // The Skip button (or its key): to the end of the segment playing now, or on to the next episode.
        const act = this.segmentNow(cur);
        if (act.kind === 'button') {
          v.currentTime = act.seg.end;
          this.pushState({ prompt: undefined });
        } else if (act.kind === 'next') this.playNext();
        break;
      }
      case 'next':
        this.playNext();
        break;
      case 'stats':
        this.toggleStats();
        break;
      case 'upscaling':
      case 'picture-mode':
        if (c.type === 'upscaling') this.opts.saveUpscaling?.(c.on);
        else this.opts.savePictureMode?.(c.mode);
        // A file opened while neither was on wasn't asked for in the way that lets its frames be read.
        if (this.wantsCanvas() && cur.method === 'DirectPlay' && !this.hls && !v.crossOrigin && !this.canvasBlocked) {
          this.pushState({ upscaling: this.upscalingState(), pictureMode: this.pictureModeState() });
          void this.reload(v.currentTime);
        } else this.syncUpscaler();
        break;
      case 'sub-lift':
        this.subLift = clamp(c.pct, 0, 60);
        break;
      case 'set':
        if (!(c.prop in PLAYER_DEFAULTS) || UNSUPPORTED.includes(c.prop)) return;
        this.pushState({ props: { ...this.state.props, [c.prop]: c.value } });
        this.applyProp(c.prop);
        if (REMEMBERED_PROPS.includes(c.prop) || c.prop === 'sub-pos') this.opts.savePref(c.prop, c.value);
        break;
      case 'reset': {
        const props = { ...this.state.props } as Record<string, unknown>;
        for (const p of c.props) if (p in PLAYER_DEFAULTS) props[p] = PLAYER_DEFAULTS[p];
        this.pushState({ props: props as PlayerProps });
        for (const p of c.props) {
          this.applyProp(p);
          if (REMEMBERED_PROPS.includes(p) || p === 'sub-pos') this.opts.savePref(p, undefined);
        }
        break;
      }
    }
  }

  private applyProp(p: PlayerProp) {
    if (p === 'sub-ass-override' && this.cur) this.loadSubtitles(this.cur);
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
        console.warn("Upscaling and picture modes aren't available here:", e);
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

  /** Whether the server lets the page read its video (CORS), asked with a 1-byte request until it says yes. */
  private async corsOk(server: string, url: string): Promise<boolean> {
    if (this.corsServers.has(server)) return true;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 5000);
    let ok = false;
    try {
      const r = await fetch(url, { headers: { Range: 'bytes=0-0' }, signal: ctrl.signal, cache: 'no-store' });
      ok = r.ok;
      void r.body?.cancel().catch(() => undefined);
    } catch {
      ok = false;
    }
    window.clearTimeout(timer);
    if (ok) this.corsServers.add(server);
    return ok;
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
    if (!c || c.audioIndex === id) return;
    c.audioIndex = id;
    this.pushState({ tracks: tracksOf(c) });
    this.trackChanged(c, 'audio');
    this.reload(this.video?.currentTime ?? this.state.position);
  }

  private setSub(id: number) {
    const c = this.cur;
    if (!c || (c.subtitleIndex ?? -1) === id) return;
    const wasBurnedIn = c.burnedIn;
    c.subtitleIndex = id;
    const sub = (c.source.MediaStreams || []).find((x: any) => x.Type === 'Subtitle' && x.Index === id);
    this.pushState({ tracks: tracksOf(c) });
    this.trackChanged(c, 'sub');
    // Picture subtitles are burned in by the server, so turning one on or off restarts the stream.
    if (wasBurnedIn || (sub && isImageSub(sub.Codec))) {
      this.cues = [];
      this.ass = null;
    this.ass = null;
      this.reload(this.video?.currentTime ?? this.state.position);
    } else this.loadSubtitles(c);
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
    // The host isn't on screen yet; the root element is, and the player fills it.
    document.documentElement.requestFullscreen?.().catch(() => undefined);
  }

  private toggleFullscreen() {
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

  /** Called by the host on fullscreenchange. */
  setFullscreen(on: boolean) {
    if (on !== this.state.fullscreen) this.pushState({ fullscreen: on });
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
        this.pushState({ notice: { text: skippedLabel(act.seg.type), id: Date.now() } });
      } else if (act.kind === 'auto-next') {
        c.skipped.add(segmentKey(act.seg));
        void this.playNext();
      } else if (act.kind === 'button') prompt = { kind: 'skip', label: skipLabel(act.seg.type) };
      else if (act.kind === 'next' && c.next) {
        const n = c.next;
        prompt = {
          kind: 'next',
          title: n.Name || '',
          code: n.ParentIndexNumber != null && n.IndexNumber != null ? `S${n.ParentIndexNumber} · E${n.IndexNumber}` : '',
          image: n.ImageTags?.Primary ? `${c.req.session.server}/Items/${n.Id}/Images/Primary?maxWidth=480&tag=${n.ImageTags.Primary}` : undefined,
        };
      }
    }
    if (JSON.stringify(prompt) !== JSON.stringify(this.state.prompt)) this.pushState({ prompt });
  }

  private async playNext() {
    const c = this.cur;
    if (!c?.next) return;
    const next = c.next;
    try {
      await this.reportStopped();
      await this.play({ session: c.req.session, itemId: next.Id, startTicks: next.UserData?.PlaybackPositionTicks || undefined });
    } catch (e: any) {
      this.fail(e?.message || String(e));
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
    const ahead = Math.max(0, (bufferedEnd(v) ?? v.currentTime) - v.currentTime);
    return [
      `Playback: ${c.method === 'DirectPlay' ? 'direct (the original file)' : 'converted by the server'}${c.burnedIn ? ', subtitles burned in' : ''}`,
      `Picture: ${v.videoWidth}×${v.videoHeight}${vs?.Codec ? ` · source ${vs.Codec.toUpperCase()} ${vs.Width ?? ''}×${vs.Height ?? ''}` : ''}`,
      `Audio: ${as ? [as.Codec?.toUpperCase(), as.Channels ? `${as.Channels} ch` : '', as.Language].filter(Boolean).join(' · ') : 'default'}`,
      `File: ${[src.Container, src.Bitrate ? `${(src.Bitrate / 1e6).toFixed(1)} Mbps` : ''].filter(Boolean).join(' · ') || 'unknown'}`,
      `Buffered ahead: ${ahead.toFixed(1)} s`,
      q ? `Dropped frames: ${q.droppedVideoFrames} of ${q.totalVideoFrames}` : '',
      `Upscaling: ${this.upscalingLine()}`,
      `Picture mode: ${this.pictureModeLine()}`,
    ].filter(Boolean);
  }

  private pictureModeLine(): string {
    const m = this.pictureModeState();
    const name = { standard: 'Standard', vivid: 'Vivid', cinema: 'Cinema' }[m.mode];
    if (m.blocked === 'hdr') return `${name}, not used for HDR video`;
    if (m.blocked) return `${name}, not available for this video`;
    return name;
  }

  private upscalingLine(): string {
    const u = this.upscalingState();
    if (!u.on) return 'off';
    if (u.blocked === 'hdr') return 'not used for HDR video';
    if (u.blocked) return 'not available for this video';
    return u.active ? `AMD FSR 1, ${u.active.from.join('×')} → ${u.active.to.join('×')}` : 'not needed at this size';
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
    const on = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* action not supported here */
      }
    };
    on('play', () => this.command({ type: 'toggle-pause' }));
    on('pause', () => this.command({ type: 'toggle-pause' }));
    on('seekbackward', (d) => this.command({ type: 'seek-rel', by: -(d.seekOffset || 10) }));
    on('seekforward', (d) => this.command({ type: 'seek-rel', by: d.seekOffset || 10 }));
    on('seekto', (d) => d.seekTime != null && this.command({ type: 'seek', to: d.seekTime }));
    on('nexttrack', c.next ? () => this.command({ type: 'next' }) : null);
    on('stop', () => this.command({ type: 'stop' }));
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

function bufferedEnd(v: HTMLVideoElement) {
  const t = v.currentTime;
  for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= t + 0.5 && v.buffered.end(i) >= t) return v.buffered.end(i);
  return undefined;
}

function mediaError(v: HTMLVideoElement) {
  const code = v.error?.code;
  const text =
    code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
      ? "This browser can't play this video's format."
      : code === MediaError.MEDIA_ERR_DECODE
        ? "This browser couldn't decode the video."
        : code === MediaError.MEDIA_ERR_NETWORK
          ? 'The connection to the server dropped.'
          : 'The video stopped playing.';
  return new Error(text);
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

function chaptersOf(item: any): number[] {
  return (item.Chapters || []).map((c: any) => (c.StartPositionTicks || 0) / TICKS).filter((t: number) => t >= 0);
}

/** Audio and subtitle tracks for the settings sheet, from Jellyfin's stream list. `id` is the Jellyfin stream index. */
function tracksOf(c: Current): TrackInfo[] {
  const streams: any[] = c.source?.MediaStreams || [];
  const out: TrackInfo[] = [];
  for (const x of streams) {
    if (x.Type !== 'Audio' && x.Type !== 'Subtitle') continue;
    const audio = x.Type === 'Audio';
    out.push({
      id: x.Index,
      type: audio ? 'audio' : 'sub',
      title: x.Title || undefined,
      lang: x.Language || undefined,
      codec: x.Codec || undefined,
      channels: x.Channels || undefined,
      external: !!x.IsExternal,
      forced: !!x.IsForced,
      selected: audio ? x.Index === c.audioIndex : x.Index === c.subtitleIndex,
    });
  }
  // With no audio choice made yet, the first track is what plays.
  if (c.audioIndex == null) {
    const first = out.find((t) => t.type === 'audio');
    if (first) first.selected = true;
  }
  return out;
}

let profileCache: unknown;

/**
 * Which kinds of HDR the server may send as they are, per codec (Jellyfin's VideoRangeType), after
 * Jellyfin's own web app. Desktop browsers and Safari show HDR10 and HLG (tone-mapped on a standard
 * screen); Chrome on a phone and Firefox off the Mac don't, so there HDR is converted. Dolby Vision
 * with an HDR10, HLG or SDR base layer plays that layer. Profile 5 has no such layer: decoded as
 * plain HEVC it comes out green and purple, so it's sent as it is only where the browser decodes
 * Dolby Vision itself (Safari on Apple devices) and converted everywhere else.
 */
export function videoRanges(can: (type: string) => boolean, ua: string, chromium: boolean) {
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
 */
export function browserProfile() {
  if (profileCache) return profileCache;
  const v = document.createElement('video');
  const can = (type: string) => v.canPlayType(type) !== '';
  const ua = navigator.userAgent;
  const chromium = /Chrome\//.test(ua) && !/Edge\//.test(ua);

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

  const direct: Record<string, unknown>[] = [];
  if (mp4Video.length) direct.push({ Container: 'mp4,m4v,mov', Type: 'Video', VideoCodec: mp4Video.join(','), AudioCodec: audio.join(',') });
  if (webmVideo.length) direct.push({ Container: 'webm', Type: 'Video', VideoCodec: webmVideo.join(','), AudioCodec: webmAudio.join(',') });
  if (mkv && mp4Video.length)
    direct.push({ Container: 'mkv', Type: 'Video', VideoCodec: mp4Video.join(','), AudioCodec: audio.filter((a) => a !== 'alac').join(',') });

  const textSubs = ['srt', 'subrip', 'ass', 'ssa', 'vtt', 'webvtt', 'smi', 'ttml', 'mov_text', 'sub'];
  const ranges = videoRanges(can, ua, chromium);
  const rangeIs = (types: string[]) => ({ Condition: 'EqualsAny', Property: 'VideoRangeType', Value: types.join('|'), IsRequired: false });
  profileCache = {
    Name: 'Marquee (browser)',
    MaxStreamingBitrate: MAX_BITRATE,
    MaxStaticBitrate: MAX_BITRATE,
    DirectPlayProfiles: direct,
    TranscodingProfiles: [
      {
        Container: 'ts',
        Type: 'Video',
        VideoCodec: 'h264',
        AudioCodec: ['aac', 'mp3', audio.includes('ac3') && 'ac3'].filter(Boolean).join(','),
        Context: 'Streaming',
        Protocol: 'hls',
        MaxAudioChannels: '6',
        MinSegments: '1',
        BreakOnNonKeyFrames: true,
      },
    ],
    ContainerProfiles: [],
    CodecProfiles: [
      // Browsers decode 8-bit H.264 only.
      {
        Type: 'Video',
        Codec: 'h264',
        Conditions: [{ Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false }, rangeIs(ranges.h264)],
      },
      { Type: 'Video', Codec: 'hevc', Conditions: [rangeIs(ranges.hevc)] },
      { Type: 'Video', Codec: 'av1', Conditions: [rangeIs(ranges.av1)] },
      { Type: 'Video', Codec: 'vp9', Conditions: [rangeIs(ranges.vp9)] },
    ],
    // Text subtitles come as WebVTT beside the video; picture subtitles get burned in when chosen.
    SubtitleProfiles: textSubs.map((Format) => ({ Format, Method: 'External' })),
    ResponseProfiles: [],
  };
  return profileCache;
}
