// A playback session on Windows: resolves the Jellyfin stream, drives mpv (a program of its own, see
// mpv.ts and playerWindow.ts), reports progress back to the server, feeds the controls over it, and
// handles skipping (intros, credits…), the next episode and a connection that drops. The web and Mac
// apps' player is src/web/player.ts; the two behave alike.
import { net } from 'electron';
import { Early } from './early';
import { NEAR } from '../src/keyframes';
import { answers, fetchJson, onServer, REQUEST_TIMEOUT_MS } from './http';
import { Mpv } from './mpv';
import { findSegments, segmentAt, segmentKey, skipLabel, skippedLabel, type Segment, type SkipPrefs } from './segments';
import { fileLine, pictureLine, pictureModeLine, rangeName, rateLine, soundLine, trackNotice } from './names';
import { comingDown, convertedTo, NOT_CONVERTED, QualityKeeper, within, type Limit, type Quality } from './quality';
import {
  blankState, chapterAt, chapterFrom, chaptersOf, fileForStills, following, followsOn, isHdr, knows, nearNext, NEXT_AGAIN_MS, noteOf, QUIET_MS, RECONNECTING, REPORT_MS,
  ReportQueue, RETRY_MS, STALL_MS, Superseded, TICKS, titles, trickplayFor,
} from './playerInfo';
import type { PlayerWindows } from './playerWindow';
import { PICTURE_MODES, PLAYER_DEFAULTS, REMEMBERED_PROPS } from './types';
import { isOver, saidIn, saidUntil } from './said';
import { inCopy } from './smaller';
import {
  audioChoice, firstTracks, inLook, isImageSub, keptUnder, propsFor, sourceTracks, subChoice, trackAfter, type StreamInfo, type TrackChoice, type TrackMemory,
} from './tracks';
import type {
  GlassLayout, LocalMedia, OverlayCommand, OverlayState, PictureMode, PictureModeState, PlayRequest, PlayerEvent, PlayerProp, PlayerProps, Session, TrackInfo,
} from './types';

/** Private address the overlay loads scrubbing thumbnails from (see thumbnailSheet). */
export const THUMBS_SCHEME = 'marquee-thumbs';

/** A video as mpv gets it. */
interface Stream {
  /** Where mpv reads it: the server's address, or the downloaded file. */
  url: string;
  /** What the server calls this playing of it. */
  session?: string;
  /** The server makes it from the file while it plays. Its sound and subtitles go by the server's numbers. */
  converted?: boolean;
  /** Its subtitles are drawn into the picture. */
  burnedIn?: boolean;
}

interface Current {
  req: PlayRequest;
  item: any;
  source: any;
  /** The file as it is, and what mpv has open: that, or something smaller. */
  file: Stream;
  stream?: Stream;
  /** What the server has to keep to (electron/quality.ts). Undefined for the file as it is. */
  limit?: Limit;
  /** It couldn't be had: the video stays as it is, until something else is picked. */
  whole?: boolean;
  /** What it last played with, to go back to when a change can't be had. */
  plays?: { audio?: number; sub?: number; limit?: Limit; picked?: Quality };
  /** Tracks that were picked and that mpv hasn't changed to yet, by its numbers (-1: none). The keys go on from these. */
  asked?: { audio?: number; sub?: number };
  audioIndex?: number;
  subtitleIndex?: number;
  /** Intros, recaps, credits… from the server, and what Settings says to do in each. */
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
  /** The subtitle it started with (the others are added once it plays). */
  firstSubtitle?: number;
  /** That one, while it's a file that's still on its way. Until it's here mpv shows none, which nobody chose. */
  coming?: Promise<void>;
  /**
   * After a skip back: the subtitles that say what's said (its number for the server, and for mpv once it shows), and up
   * to where they do, in seconds (said.ts). `instead`: mpv's number of the ones that are chosen. `over`: they're on their
   * way out, and mpv may still say that they're on.
   */
  said?: { index: number; until: number; id?: number; instead?: number; over?: boolean };
  /** Playing the downloaded copy on this computer (electron/downloads.ts). */
  local?: LocalMedia;
  /** Where it last ended too soon (seconds), and how many times in a row. */
  cut?: { at: number; times: number };
}

/** How long mpv may take to open a video: a server's disks may have to wake up first. */
const OPEN_MS = 120_000;
/** A video that ends with more than this many seconds to go was cut off. */
const CUT_OFF_S = 10;
/** What mpv says about the video it has open. While another is being opened they're still about the last one, or nothing: see load(). */
const ABOUT_THE_VIDEO = ['duration', 'demuxer-cache-time', 'chapter-list', 'track-list'];

/**
 * How the picture is drawn: the best mpv has, and then lighter on the graphics each time (profiles in
 * mpv.conf). At its lightest there's no glass behind the controls either.
 */
const DRAWING = ['', 'marquee-lighter', 'marquee-lightest'];
const LIGHTEST = DRAWING.length - 1;
/** Our shaders: the frosted glass behind the controls, and the picture modes. */
const GLASS = '~~/shaders/marquee-glass.glsl';
const PICTURE = '~~/shaders/marquee-colour.glsl';
/** Too slow: this share of the frames came too late to be shown, this many checks in a row. */
export const TOO_SLOW = { ms: 1_500, share: 0.2, times: 2 };

/** How often Auto looks at the connection. */
export const LOOK = { ms: 1_000 };
/** What the server is told (Jellyfin's DeviceProfile): mpv plays any file as it is. */
const AS_IT_IS = {
  Name: 'Marquee (mpv)',
  MaxStreamingBitrate: 1_000_000_000,
  MaxStaticBitrate: 1_000_000_000,
  DirectPlayProfiles: [{ Type: 'Video' }, { Type: 'Audio' }],
  TranscodingProfiles: [],
  SubtitleProfiles: ['srt', 'subrip', 'ass', 'ssa', 'vtt', 'webvtt', 'pgs', 'pgssub', 'dvdsub', 'dvbsub', 'sub', 'smi'].map((Format) => ({ Format, Method: 'Embed' })),
};
/** The same when it's to make something smaller. mpv plays all of it. */
const TO_CONVERT = {
  Name: 'Marquee (mpv)',
  DirectPlayProfiles: [],
  TranscodingProfiles: [
    {
      Container: 'ts', Type: 'Video', Protocol: 'hls', Context: 'Streaming', VideoCodec: 'hevc,h264', AudioCodec: 'aac,ac3,eac3,mp3', MaxAudioChannels: '6',
      MinSegments: 1, BreakOnNonKeyFrames: true,
    },
  ],
  // Text comes beside the video. Subtitles that are pictures aren't here, so the server draws them into it.
  SubtitleProfiles: ['srt', 'subrip', 'ass', 'ssa', 'vtt', 'webvtt'].map((Format) => ({ Format, Method: 'External' })),
};
/** Subtitles that take longer than this to come are worth a word. */
const SLOW_SUBTITLES_MS = 1_500;
/** How long a video that could play waits for its subtitles, when they're a file of their own. */
const WITH_SUBTITLES_MS = 400;

/** How long mpv has to act on the keyboard's Play key before Marquee does. */
const PLAY_KEY_MS = 250;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The file that was asked for, as the server has it now, or its first one. */
const sourceIn = (req: PlayRequest, item: any, info: any) => {
  const sources: any[] = info?.MediaSources || item.MediaSources || [];
  return sources.find((m) => m.Id === req.mediaSourceId) || sources[0];
};

export class Playback {
  private mpv?: Mpv;
  /** mpv while it starts (so closing can end it), and the start every play() meanwhile shares. */
  private booting?: Mpv;
  private starting?: Promise<Mpv>;
  /** Every mpv that's still there, those on their way out too: none may outlive Marquee. */
  private all = new Set<Mpv>();
  /** Counts plays and stops: a play() that finds a newer number has been overtaken. */
  private playSeq = 0;
  /** Counts the times a video was opened: a load() that finds a newer number has been overtaken. */
  private loads = 0;
  private reports = new ReportQueue();
  private early = new Early();
  private quality = new QualityKeeper(() => this.opts.quality?.());
  /** For Auto: where the video was when it was last looked at. */
  private lookTimer?: NodeJS.Timeout;
  private before?: { now: number; played: number; waited: boolean };
  private volumeTimer?: NodeJS.Timeout;
  private cur?: Current;
  private progressTimer?: NodeJS.Timeout;
  private seekTimer?: NodeJS.Timeout;
  private stateTimer?: NodeJS.Timeout;
  private stallTimer?: NodeJS.Timeout;
  private statsTimer?: NodeJS.Timeout;
  /** mpv has the video open, with its sound and subtitles chosen. */
  private loaded = false;
  /** The connection has gone, and reconnect() is getting the video back. `at`: where it stopped. `ended`: mpv has given up on it. */
  private lost?: { at: number; ended: boolean };
  /** mpv is seeking, or waiting for more of the video: either shows the spinner. */
  private seeking = false;
  private starved = false;
  /** mpv is at the end of what it can get. */
  private atEnd = false;
  /** Which of DRAWING this computer's graphics can keep up with, found out while playing. Marquee starts with the best. */
  private drawing = 0;
  /** Another video, or another place in it, since the frames were last counted. */
  private jumped = false;
  /** How often it was moved to another place. */
  private moves = 0;
  /** Jumps that wait for mpv to say what's loaded before they begin. */
  private asking = 0;
  private state: OverlayState = blankState();
  /** Where the picture sits inside mpv's window (letterbox margins), from osd-dimensions. */
  private osd = { w: 0, h: 0, ml: 0, mt: 0 };
  private glassLayout?: GlassLayout;
  /** Which of our shaders this mpv runs (gpu-next only), until one reports an error. */
  private shaders = { glass: false, picture: false };
  private shadersBusy = false;
  private shadersDirty = false;
  private lastShaders = '';
  private lastShaderOpts = '';
  /** The user's subtitle position, and how far it's currently lifted for the controls. */
  private subPosBase = 100;
  private subLift = 0;
  /** Scrubbing thumbnails of the playing item, with the sheets fetched so far. */
  private thumbs?: { itemId: string; sourceId: string; width: number; sheetCount: number; sheets: Map<number, { type: string; body: ArrayBuffer }> };

  constructor(
    private opts: {
      version: string;
      mpvExe: () => string;
      configDir: () => string | undefined;
      /** Writes mpv's key file from the player keys in Settings and returns its path. */
      inputConf: () => string | undefined;
      deviceId: () => string;
      fullscreen: () => boolean;
      prefs: () => Partial<PlayerProps>;
      savePref: (prop: PlayerProp, value: unknown) => void;
      /** The volume it was left at, and saving it. */
      volume: () => { level: number; muted: boolean };
      saveVolume: (v: { level: number; muted: boolean }) => void;
      /** What was chosen before in a show or a movie (keptUnder), and saving it. */
      trackMemory: (id: string) => TrackMemory | undefined;
      rememberTracks: (id: string, patch: TrackChoice) => void;
      /** Picture mode (Standard unless changed), and saving the choice. */
      pictureMode: () => PictureMode;
      savePictureMode: (mode: PictureMode) => void;
      /** What videos start with (electron/quality.ts): Auto unless changed. */
      quality?: () => Quality | undefined;
      /** Whether the next episode plays by itself at the end of this one. */
      autoplayNext: () => boolean;
      /** What to do in intros, credits and the rest (Settings > Skipping). */
      skipPrefs?: () => SkipPrefs;
      windows: Pick<PlayerWindows, 'prepare' | 'attach' | 'act' | 'send' | 'close'>;
      emit: (e: PlayerEvent) => void;
      /** The player is about to leave the screen: the app comes to the front while Marquee's windows still are. */
      closing?: () => void;
      /** The downloaded copy of an item, if there is one. */
      local?: (itemId: string) => Promise<LocalMedia | null>;
      /** Where a downloaded title was left, and whether the server heard. */
      savePosition?: (itemId: string, positionTicks: number, synced: boolean) => void;
      /** The downloaded episode after this one, for Up Next without a connection. */
      nextDownloaded?: (item: any) => any | undefined;
    },
  ) {}

  // ---------- Jellyfin HTTP ----------

  private authHeader(s: Session) {
    return (
      `MediaBrowser Client="Marquee", Device="Windows", DeviceId="${this.opts.deviceId()}", ` +
      `Version="${this.opts.version}", Token="${s.token}"`
    );
  }

  private async api(s: Session, path: string, init: RequestInit = {}): Promise<any> {
    return fetchJson(s.server + path, { ...init, headers: { Authorization: this.authHeader(s), 'Content-Type': 'application/json', ...(init.headers || {}) } });
  }

  private async getItem(s: Session, id: string) {
    try {
      return await this.api(s, `/Items/${id}?userId=${s.userId}`);
    } catch (e: any) {
      // Servers before 10.9 only have the longer address. Any other failure (no answer, signed out) is the same there.
      if (e?.status !== 400 && e?.status !== 404 && e?.status !== 405) throw e;
      return await this.api(s, `/Users/${s.userId}/Items/${id}`);
    }
  }

  /** Sends a report for the video open now, after the ones before it. Resolves once it's sent (or couldn't be). */
  private report(path: string, body: Record<string, unknown>): Promise<void> {
    const c = this.cur;
    if (!c) return Promise.resolve();
    this.keepPlace(c, body, false);
    const send = () =>
      this.api(c.req.session, path, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(REPORT_MS) }).then(
        () => this.keepPlace(c, body, true),
        () => undefined,
      );
    return this.reports.add(send, body.EventName === 'TimeUpdate');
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
      PlaySessionId: c.stream?.session ?? c.file.session,
      PositionTicks: Math.round(this.state.position * TICKS),
      IsPaused: this.state.paused,
      CanSeek: true,
      PlayMethod: c.stream?.converted ? 'Transcode' : 'DirectPlay',
      AudioStreamIndex: c.audioIndex,
      SubtitleStreamIndex: c.subtitleIndex ?? -1,
      ...extra,
    };
  }

  // ---------- Overlay state ----------

  getState(): OverlayState {
    return { ...this.state };
  }

  /** Push state to the overlay. Position updates are throttled; everything else is immediate. */
  private pushState(patch: Partial<OverlayState>, immediate = true) {
    Object.assign(this.state, patch);
    if (immediate) {
      clearTimeout(this.stateTimer);
      this.stateTimer = undefined;
      this.opts.windows.send('overlay:state', this.state);
    } else if (!this.stateTimer) {
      this.stateTimer = setTimeout(() => {
        this.stateTimer = undefined;
        this.opts.windows.send('overlay:state', this.state);
      }, 150);
    }
  }

  // ---------- mpv lifecycle ----------

  /** The running mpv, or a new one. Two videos started at once share the same start, so there's never a second player. */
  private ensureMpv(): Promise<Mpv> {
    if (this.starting) return this.starting;
    if (this.mpv?.alive) return Promise.resolve(this.mpv);
    const starting = this.startMpv().finally(() => {
      if (this.starting === starting) this.starting = undefined;
    });
    return (this.starting = starting);
  }

  private async startMpv(): Promise<Mpv> {
    const volume = this.opts.volume();
    // mpv gets its own native window; the controls overlay is pinned above it.
    const args = [
      '--no-terminal',
      '--osc=no',
      '--osd-level=0',
      '--autofit=75%x75%',
      '--title=${?media-title:${media-title}}${!media-title:Marquee}',
      this.opts.fullscreen() ? '--fs' : '--no-fs',
      `--volume=${Math.max(0, Math.min(130, Math.round(volume.level)))}`,
      `--mute=${volume.muted ? 'yes' : 'no'}`,
    ];
    for (const [k, v] of Object.entries(this.opts.prefs())) if (REMEMBERED_PROPS.includes(k as PlayerProp) && v != null) args.push(`--${k}=${v === true ? 'yes' : v === false ? 'no' : v}`);
    if (process.env.MARQUEE_MPV_LOG) args.push(`--log-file=${process.env.MARQUEE_MPV_LOG}`);
    const cfg = this.opts.configDir();
    if (cfg) args.unshift(`--config-dir=${cfg}`, '--config=yes', ...this.wantedShaders().map((x) => `--glsl-shaders-append=${x}`));
    if (cfg && this.drawing) args.push(`--profile=${DRAWING[this.drawing]}`);
    this.lastShaders = String(this.wantedShaders());
    // Keys come from Settings > Keyboard Shortcuts; mpv's own default keys stay off, so a key the user
    // took away from an action (q to close, say) doesn't fall back to mpv quitting itself.
    const keys = this.opts.inputConf();
    if (keys) args.push(`--input-conf=${keys}`, '--input-default-bindings=no');
    const mpv = new Mpv(this.opts.mpvExe(), args);
    this.booting = mpv;
    mpv.on('gone', () => void this.onGone(mpv));
    // A key pressed in its window counts from the first moment.
    mpv.on('event', (msg: any) => (this.mpv === mpv || (this.booting === mpv && msg.event === 'client-message')) && this.onEvent(msg));
    try {
      // Making the controls' window holds everything up for a moment. mpv's own window, which takes keys,
      // comes soon after its pipe: we have to be free to listen by then, so mpv is started second.
      await this.opts.windows.prepare(this.opts.fullscreen());
      if (this.booting !== mpv) throw new Superseded();
      this.all.add(mpv);
      void mpv.ended.then(() => this.all.delete(mpv));
      await mpv.start();
      if (this.booting !== mpv) throw new Superseded();
      await this.opts.windows.attach(mpv.pid!, () => mpv.alive && this.booting === mpv, (how) => this.pushState(how));
    } catch (e) {
      mpv.kill();
      if (this.booting === mpv) this.booting = undefined;
      throw e;
    }
    this.booting = undefined;
    this.mpv = mpv;

    mpv.on('prop', (name: string, v: any) => this.mpv === mpv && this.onProp(name, v));

    for (const p of ['time-pos', 'pause', 'paused-for-cache', 'seeking', 'eof-reached', 'idle-active', 'volume', 'mute', 'fullscreen', 'osd-dimensions', ...ABOUT_THE_VIDEO, ...Object.keys(PLAYER_DEFAULTS)])
      await mpv.observe(p);

    // Glass and picture modes need the libplacebo renderer; each turns off if mpv reports an error in it.
    const next = !!cfg && String(await mpv.get<string>('current-vo').catch(() => '')).startsWith('gpu-next');
    this.shaders = { glass: next && this.drawing < LIGHTEST, picture: next };
    this.state.glass = this.shaders.glass;
    this.applySubPos(); // the controls may have come up before mpv did
    await mpv.command('request_log_messages', 'error').catch(() => undefined);
    if (cfg) this.watchDrawing(mpv);
    return mpv;
  }

  private onProp(name: string, v: any) {
    if (name in PLAYER_DEFAULTS) {
      if (name === 'sub-pos') v = this.subPosBase;
      if (name === 'speed') this.jumped = true;
      if (v != null) this.pushState({ props: { ...this.state.props, [name]: v } });
      return;
    }
    if (ABOUT_THE_VIDEO.includes(name)) return void (this.loaded && this.onVideoProp(name, v));
    switch (name) {
      // Until the video is open, or while its connection is down, the state says where and how it's to go on.
      case 'time-pos':
        if (typeof v !== 'number' || !this.ready) break;
        this.state.position = v;
        // (Before it's there, mpv may still say where it was.)
        if (this.cur?.said?.id !== undefined && isOver(v, this.cur.said.until)) this.hush(this.cur);
        this.updatePrompt();
        this.pushState({}, false);
        break;
      case 'pause':
        if (this.ready) void this.askPaused();
        break;
      case 'paused-for-cache':
      case 'seeking':
        if (name === 'seeking') this.seeking = !!v;
        else this.starved = !!v;
        if (this.starved && this.before) this.before.waited = true;
        this.jumped = true;
        // mpv has got through again by itself, before reconnect() had to do it.
        if (this.loaded && this.lost && !this.lost.ended && !this.waiting) this.goOn(this.mpv!, this.lost.at);
        this.showWaiting();
        break;
      case 'eof-reached':
        this.atEnd = !!v;
        if (v) this.onEnd();
        break;
      case 'idle-active':
        // Left without a video by the Stop key of a keyboard, which Windows hands to mpv.
        if (v && this.mpv?.stopped) this.stop();
        break;
      case 'volume':
        if (typeof v !== 'number') break;
        this.pushState({ volume: v });
        this.rememberVolume();
        break;
      case 'mute':
        this.pushState({ muted: !!v });
        this.rememberVolume();
        break;
      case 'fullscreen':
        this.pushState({ fullscreen: !!v });
        break;
      case 'osd-dimensions':
        if (v && typeof v.w === 'number') {
          this.osd = { w: v.w, h: v.h, ml: v.ml || 0, mt: v.mt || 0 };
          this.applyShaders();
        }
        break;
    }
  }

  /** `opening`: its tracks are still the ones Marquee chose, not the person. */
  private onVideoProp(name: string, v: any, opening = false) {
    switch (name) {
      case 'duration':
        if (typeof v === 'number' && v > 0) this.pushState({ duration: v });
        break;
      case 'demuxer-cache-time':
        if (typeof v !== 'number') break;
        this.pushState({ bufferedTo: v }, false);
        this.watchStall();
        break;
      case 'chapter-list': {
        // The server's chapters stay if the file has none of its own.
        const list = (Array.isArray(v) ? v : []).filter((c: any) => typeof c.time === 'number');
        if (list.length) this.pushState({ chapters: list.map((c: any) => c.time), chapterNames: list.map((c: any) => String(c.title || '')) });
        break;
      }
      case 'track-list':
        // A converted video has one sound track and no subtitles: what there is to choose from is what the file has.
        if (this.cur?.stream?.converted) break;
        this.pushState({ tracks: this.asChosen((Array.isArray(v) ? v : []).map(toTrack).filter((t: TrackInfo) => t.type !== 'video')) });
        for (const type of ['audio', 'sub'] as const) {
          const on = this.state.tracks.find((t) => t.type === type && t.selected)?.id ?? -1;
          if (this.cur?.asked?.[type] === on) delete this.cur.asked[type];
        }
        this.syncSelection(!opening);
        break;
    }
  }

  /** What's marked in the sheet is what somebody chose, also while what's said shows for a moment. */
  private asChosen(tracks: TrackInfo[]) {
    const said = this.cur?.said;
    if (said?.id === undefined) return tracks;
    const shows = tracks.some((t) => t.type === 'sub' && t.id === said.id && t.selected);
    if (!shows) {
      if (said.over) this.cur!.said = undefined;
      return tracks;
    }
    return tracks.map((t) => (t.type === 'sub' ? { ...t, selected: t.id === said.instead } : t));
  }

  /** The video can be played and moved through. If not, Play, Pause and seeking set how it goes on (see goOn). */
  private get ready() {
    return this.loaded && !this.lost;
  }

  /** mpv needs a moment, or more of the video. */
  private get waiting() {
    return this.seeking || this.starved;
  }

  private showWaiting() {
    if (!this.ready) return;
    if (this.state.buffering !== this.waiting) this.pushState({ buffering: this.waiting });
    this.watchStall();
  }

  /** The next video opens at the volume this one was left at. Saved once it settles, not at every step of a drag. */
  private rememberVolume() {
    clearTimeout(this.volumeTimer);
    this.volumeTimer = setTimeout(() => this.saveVolume(), 500);
  }

  private saveVolume() {
    if (!this.volumeTimer) return;
    clearTimeout(this.volumeTimer);
    this.volumeTimer = undefined;
    const v = { level: Math.round(this.state.volume), muted: this.state.muted };
    const was = this.opts.volume();
    if (v.level !== was.level || v.muted !== was.muted) this.opts.saveVolume(v);
  }

  private onEvent(msg: any) {
    if (msg.event === 'log-message') {
      const text = `${msg.prefix || ''} ${msg.text || ''}`;
      // An error that doesn't say which shader turns both off: a broken one can stop the other too.
      const general = /user shader/i.test(text);
      if (this.shaders.glass && (general || /marquee.glass|MQBLURX/i.test(text))) {
        this.shaders.glass = false;
        this.pushState({ glass: false });
      }
      if (this.shaders.picture && (general || /marquee.(picture|colour)|mq_mode|MQ_VIVID/i.test(text))) {
        this.shaders.picture = false;
        this.pushState({ pictureMode: this.pictureModeState() });
      }
      return;
    }
    if (msg.event === 'client-message') {
      const [name] = msg.args || [];
      if (name === 'marquee-skip') this.skipSegment();
      if (name === 'marquee-next') this.playNext();
      // Keys pressed while mpv's own window has focus are forwarded to the controls.
      if (name === 'marquee-key' && msg.args[1]) this.opts.windows.send('overlay:key', String(msg.args[1]));
    } else if (msg.event === 'file-loaded' || msg.event === 'playback-restart') {
      this.jumped = true;
      if (msg.event === 'playback-restart') void this.showSaid();
    } else if (msg.event === 'seek') {
      this.moved();
      clearTimeout(this.seekTimer);
      this.seekTimer = setTimeout(() => {
        if (this.cur?.started) this.report('/Sessions/Playing/Progress', this.progressBody({ EventName: 'TimeUpdate' }));
      }, 800);
    } else if (msg.event === 'end-file' && this.loaded) {
      // It ends with "eof-reached" (mpv.conf: keep-open). This is mpv letting go of the video by itself.
      if (msg.reason === 'eof') this.onEnd();
      else if (msg.reason === 'error') this.fail(`This video couldn’t be played (${msg.file_error || 'unknown error'}).`);
    }
  }

  /** What's playing and how far it is, to try again from there. */
  private place(itemId = this.cur?.item.Id as string | undefined) {
    return itemId ? { itemId, positionTicks: Math.round(this.state.position * TICKS) } : undefined;
  }

  /** The video can't go on: the player closes, and the page says why and offers to try again from here. */
  private fail(message: string, itemId?: string) {
    this.opts.emit({ type: 'error', message, at: this.place(itemId) });
    this.stop();
  }

  /** mpv has shown all it could get: the whole video, or what had arrived when the connection went. */
  private onEnd() {
    const c = this.cur;
    if (!c || !this.ready) return;
    const { position, duration } = this.state;
    if (!c.local && duration - position > CUT_OFF_S) {
      c.cut = { at: position, times: c.cut && Math.abs(position - c.cut.at) < 1 ? c.cut.times + 1 : 1 };
      // Read on from there, then opened again, and it still ends there: that's all there is of it.
      if (c.cut.times < 3) return void this.reconnect(c, c.cut.times === 1);
    }
    if (c.next && !c.stay && this.opts.autoplayNext()) void this.playNext();
    else this.stop();
  }

  private async onGone(mpv: Mpv) {
    if (this.mpv !== mpv) return; // it was told to
    const at = this.place();
    this.stop();
    // Closed from its own window, or it broke down: its process knows once it has ended.
    if (!(await mpv.ended)) this.opts.emit({ type: 'error', message: 'The video player stopped unexpectedly.', at });
  }

  /** Closes the player. Its windows go at once and mpv in its own time: a video started right after gets another one. */
  private close() {
    this.booting?.kill();
    this.booting = undefined;
    this.starting = undefined;
    const mpv = this.mpv;
    this.mpv = undefined;
    this.saveVolume();
    // The server hears in the background: waiting for its answer would keep the player on the screen.
    const reported = this.reportStopped();
    this.freeConverter();
    this.letGo();
    this.cur = undefined;
    this.quality.picked = undefined;
    this.thumbs = undefined;
    this.lastShaders = this.lastShaderOpts = '';
    this.glassLayout = undefined;
    // Until the next mpv says which of our shaders it runs.
    this.shaders = { glass: false, picture: false };
    this.hideStats();
    this.opts.windows.close();
    mpv?.quit();
    // Screens refresh on 'ended', so it waits until the server has the new resume point.
    if (mpv) void reported.then(() => this.opts.emit({ type: 'ended' }));
  }

  /** What mpv says no longer counts: another file, or none, comes next. */
  private letGo() {
    this.loaded = false;
    if (this.cur) this.cur.said = this.cur.asked = undefined;
    this.lost = undefined;
    this.seeking = this.starved = this.atEnd = false;
    clearTimeout(this.stallTimer);
  }

  private async reportStopped() {
    if (!this.cur?.started) return;
    this.cur.started = false;
    clearInterval(this.progressTimer);
    clearInterval(this.lookTimer);
    await this.report('/Sessions/Playing/Stopped', this.progressBody());
  }

  /** Has the server stop making the video that's open, rather than find out for itself later. */
  private freeConverter() {
    const c = this.cur;
    const id = c?.stream?.converted && c.stream.session;
    if (!id) return;
    c.stream!.session = undefined;
    const of = `deviceId=${encodeURIComponent(this.opts.deviceId())}&playSessionId=${encodeURIComponent(id)}`;
    this.api(c.req.session, `/Videos/ActiveEncodings?${of}`, { method: 'DELETE' }).catch(() => undefined);
  }

  stop() {
    this.playSeq++;
    if (this.mpv || this.booting) this.opts.closing?.();
    this.close();
  }

  /** Closes the player and ends mpv at once (Marquee is quitting or about to be updated). */
  kill() {
    this.playSeq++;
    this.close();
    for (const mpv of this.all) mpv.kill();
  }

  /** Ends what's playing as Marquee quits. Resolves once the server knows where; null when there's nothing to tell it. */
  finish(): Promise<void> | null {
    this.kill();
    return this.reports.pending;
  }

  // ---------- When the connection drops ----------

  /**
   * mpv tries again by itself for about a minute (mpv.conf), while what's here already plays on. When
   * that has run out, the server is asked whether it's there, after waits that grow (RETRY_MS) or as
   * soon as the network is back, and then the video goes on from where it was.
   */
  private async reconnect(c: Current, ended: boolean) {
    const lost = (this.lost = { at: this.state.position, ended });
    const mine = () => this.lost === lost;
    clearTimeout(this.stallTimer);
    this.pushState({ buffering: true, status: RECONNECTING, prompt: undefined });
    for (const ms of RETRY_MS) {
      await this.pauseBeforeRetry(ms, mine);
      const there = mine() && (await answers(c.req.session.server));
      if (!mine()) return;
      if (!there) continue;
      try {
        return await this.resume(c, this.mpv!, mine);
      } catch {
        if (!mine()) return;
      }
    }
    this.fail('The connection to the server was lost.');
  }

  /** Waits `ms`, or until this computer is back on a network, or for as long as it still matters. */
  private async pauseBeforeRetry(ms: number, matters: () => boolean) {
    let was = net.isOnline();
    for (let left = ms; left > 0 && matters(); left -= 250) {
      await sleep(Math.min(250, left));
      const on = net.isOnline();
      if (on && !was) return;
      was = on;
    }
  }

  /** Gets the video going again, from where it's meant to go on now. Throws if nothing comes. */
  private async resume(c: Current, mpv: Mpv, mine: () => boolean) {
    if (this.lost!.ended) {
      // mpv still has it open and its last picture on the screen, so it only has to read on.
      const at = this.state.position;
      await this.tellPaused(mpv, this.state.paused);
      const reading = await mpv.readFrom(at, STALL_MS).then(
        async () => !(await mpv.get('eof-reached')),
        () => false,
      );
      if (!mine()) return;
      if (reading) return this.goOn(mpv, at);
      this.lost!.ended = false;
      if (c.cut) c.cut.times = 2;
    }
    // Still nothing, or mpv sits waiting on a connection that's gone: the video is opened again.
    const at = this.state.position;
    this.goesOn(c, mpv, await this.load(c, mpv, at), at);
  }

  /** The video goes on from `at` seconds, or from where it was moved to meanwhile, and stays paused if it was paused. */
  private goOn(mpv: Mpv, at: number) {
    this.lost = undefined;
    if (Math.abs(this.state.position - at) > 0.5) void mpv.command('seek', this.state.position, 'absolute+exact').catch(() => undefined);
    void this.tellPaused(mpv, this.state.paused);
    this.pushState({ loading: false, buffering: this.waiting, status: undefined });
    this.watchStall();
    if (this.atEnd) this.onEnd();
  }

  /**
   * A video can stop arriving without an error (the network changed, the computer slept). So once
   * nothing has come for a few seconds the server is asked whether it's there.
   */
  private watchStall() {
    clearTimeout(this.stallTimer);
    const c = this.cur;
    if (!c || c.local || !this.ready || !this.waiting) return;
    const wait = (ms: number, then: (id: NodeJS.Timeout) => void) => {
      const id = (this.stallTimer = setTimeout(() => still(id) && then(id), ms));
    };
    const still = (id: NodeJS.Timeout) => this.stallTimer === id && this.cur === c && this.ready && this.waiting;
    wait(QUIET_MS, async (id) => {
      const there = await answers(c.req.session.server);
      if (!still(id)) return;
      if (there) wait(STALL_MS, () => void this.reconnect(c, false));
      else void this.reconnect(c, false);
    });
  }

  // ---------- Quality (electron/quality.ts) ----------

  /** For the controls: the quality, and the file to make the timeline's pictures of. While a smaller one plays the connection has nothing left for those. */
  private atQuality(c: Current): Pick<OverlayState, 'quality' | 'file'> {
    const file = c.local?.url ?? (c.limit ? undefined : `${c.req.session.server}/Videos/${c.item.Id}/stream?static=true&mediaSourceId=${encodeURIComponent(c.source.Id)}`);
    return { quality: c.local ? undefined : this.quality.state(c.source, c.limit), file: file && fileForStills(c.source, file) };
  }

  private setQuality(q: Quality) {
    const c = this.cur;
    if (!c || c.local || this.state.quality?.chosen === q) return;
    this.quality.picked = q;
    c.whole = false;
    void this.setLimit(c, this.quality.limitFor(c.req.session.server, c.source));
  }

  /** At another quality, from where it is now or from `at` seconds. */
  private setLimit(c: Current, limit: Limit | undefined, at?: number) {
    const same = c.limit === limit;
    c.limit = limit;
    this.pushState(this.atQuality(c));
    return same ? undefined : this.reopen(c, at);
  }

  /** The video is in another place now: what it waits for there says nothing about the connection yet. */
  private moved() {
    this.quality.moved();
    this.before = undefined;
  }

  /** Once a second: whether the connection keeps up with the video, and what then, when that's left to Marquee. */
  private async keepUp(c: Current, mpv: Mpv) {
    const [played, speed] = await Promise.all(['time-pos', 'cache-speed'].map((p) => mpv.get<number>(p).catch(() => undefined)));
    if (this.cur !== c || this.mpv !== mpv) return;
    if (!this.ready || this.atEnd || c.local || typeof played !== 'number') return this.moved();
    const { before } = this;
    const now = performance.now();
    this.before = { now, played, waited: this.starved };
    if (c.whole || !before || this.state.paused) return;
    const came = (speed ?? 0) * 8;
    // The server makes it in pieces, and mpv counts the time between them too: the connection is as fast as in the best of those seconds.
    const least = !!c.limit;
    // mpv doesn't read more than it needs, so this can only show that the connection carries more than it did.
    if (least) this.quality.brings(came, true);
    const { bufferedTo = played, props } = this.state;
    const look = { passed: (now - before.now) / LOOK.ms, played: played - before.played, rate: props.speed || 1, ahead: bufferedTo - played, waited: before.waited, came, least };
    const limit = this.quality.second(c.req.session.server, c.source, c.limit, look);
    if (!limit) return;
    this.notice(comingDown(limit));
    // It couldn't be had: this one stays as it is.
    void this.setLimit(c, limit)?.then(() => c.limit !== limit && (c.whole = true));
  }

  // ---------- Subtitle lift ----------

  /** Where the subtitles are: the user's position, or higher up when that isn't clear of the controls. */
  private applySubPos() {
    const pos = Math.max(0, Math.min(150, this.subLift ? Math.min(this.subPosBase, 100 - this.subLift) : this.subPosBase));
    this.mpv?.set('sub-pos', pos).catch(() => undefined);
    this.pushState({ props: { ...this.state.props, 'sub-pos': this.subPosBase } });
  }

  // ---------- Slow graphics ----------

  /**
   * Counts the frames that came too late: mpv leaves them out to keep up with the sound, and without
   * sound it plays in slow motion instead. When they're many, and it isn't a jump or the connection,
   * this computer's graphics can't keep up, and the picture is drawn in a lighter way until Marquee quits.
   */
  private watchDrawing(mpv: Mpv) {
    let last: { at: number; dropped: number; position: number } | undefined;
    let slow = 0;
    const timer = setInterval(async () => {
      if (this.mpv !== mpv || this.drawing === LIGHTEST) return clearInterval(timer);
      const playing = this.ready && !this.state.paused && !this.waiting && !this.atEnd;
      const [dropped, position, fps, screen, minimized] = await Promise.all(
        ['frame-drop-count', 'time-pos', 'container-fps', 'display-fps', 'window-minimized'].map((p) => mpv.get<any>(p).catch(() => undefined)),
      );
      const was = this.jumped ? undefined : last;
      this.jumped = false;
      last = playing && !minimized && typeof dropped === 'number' && typeof position === 'number' ? { at: Date.now(), dropped, position } : undefined;
      if (!was || !last || last.dropped < was.dropped) return void (slow = 0);
      const seconds = (last.at - was.at) / 1000;
      const speed = this.state.props.speed || 1;
      const rate = (fps || 24) * speed;
      // A screen slower than the video leaves some out, however fast they're drawn.
      const shown = Math.min(rate, screen || rate);
      const leftOut = last.dropped - was.dropped - (rate - shown) * seconds;
      // Standing still isn't slow motion: some videos show one picture for a long time.
      const moved = last.position - was.position;
      const behind = moved > 0 ? (seconds - moved / speed) * shown : 0;
      const late = Math.max(leftOut, behind >= 1 ? behind : 0);
      slow = late > shown * seconds * TOO_SLOW.share ? slow + 1 : 0;
      if (slow < TOO_SLOW.times) return;
      // Hopelessly slow: straight to the lightest.
      this.drawing = late > shown * seconds * 0.5 ? LIGHTEST : this.drawing + 1;
      slow = 0;
      last = undefined;
      if (this.drawing === LIGHTEST && this.shaders.glass) {
        this.shaders.glass = false;
        this.pushState({ glass: false });
      }
      console.log(`The picture is drawn more lightly from here on (${DRAWING[this.drawing]}): ${Math.round(late)} of ${Math.round(shown * seconds)} frames came too late.`);
      mpv.command('apply-profile', DRAWING[this.drawing]).catch(() => undefined);
      this.applyShaders();
    }, TOO_SLOW.ms);
  }

  // ---------- Our shaders: frosted glass and picture modes ----------

  /** The overlay reports where its glass controls are; mpv blurs the video behind them. */
  setGlass(layout: GlassLayout) {
    this.glassLayout = layout;
    this.applyShaders();
  }

  /** The picture mode for the playing video: undefined (setting hidden) when mpv can't apply one. */
  private pictureModeState(): PictureModeState | undefined {
    if (!this.shaders.picture) return undefined;
    const mode = this.opts.pictureMode();
    return { mode, blocked: mode !== 'standard' && this.cur && isHdr(this.cur.source) ? 'hdr' : undefined };
  }

  /**
   * The shaders mpv has. They do nothing while there's nothing for them to do (WHEN), but each still
   * costs a copy of every frame, which the slowest graphics can't spare. Everywhere else they stay:
   * changing them means a new way of drawing, which mpv has to get ready first.
   */
  private wantedShaders(): string[] {
    if (this.drawing < LIGHTEST) return [GLASS, PICTURE];
    return this.pictureModeNow() ? [PICTURE] : [];
  }

  /** The mode the picture is drawn in, as a number. */
  private pictureModeNow() {
    const pm = this.pictureModeState();
    return pm && !pm.blocked ? PICTURE_MODES.indexOf(pm.mode) : 0;
  }

  /** Both shaders' settings go in one option, so each change sends all of them. */
  private applyShaders() {
    const mpv = this.mpv;
    if (!mpv?.alive) return;
    if (this.shadersBusy) {
      this.shadersDirty = true;
      return;
    }
    const parts = this.shaders.glass && this.glassLayout ? this.glassOpts(this.glassLayout) : [];
    if (this.shaders.picture) parts.push(`mq_mode=${this.pictureModeNow()}`);
    const opts = parts.join(',');
    const list = this.wantedShaders();
    const [newOpts, newList] = [opts !== this.lastShaderOpts, String(list) !== this.lastShaders];
    if (!newOpts && !newList) return;
    this.lastShaderOpts = opts;
    this.lastShaders = String(list);
    this.shadersBusy = true;
    const set = async () => {
      if (newOpts) await mpv.set('glsl-shader-opts', opts);
      if (newList) await mpv.set('glsl-shaders', list);
    };
    void set()
      .catch(() => undefined)
      .finally(() => {
        this.shadersBusy = false;
        if (this.shadersDirty) {
          this.shadersDirty = false;
          this.applyShaders();
        }
      });
  }

  private glassOpts({ dpr, rects }: GlassLayout): string[] {
    // Overlay CSS px -> window physical px -> picture (OUTPUT image) px.
    const parts: string[] = [];
    for (let i = 0; i < 4; i++) {
      const r = rects[i];
      const on = r && r.a > 0.001 && r.w > 0 && r.h > 0;
      const f = (n: number) => (Math.round(n * 10) / 10).toString();
      parts.push(
        `mq${i}x=${on ? f(r.x * dpr - this.osd.ml) : 0}`,
        `mq${i}y=${on ? f(r.y * dpr - this.osd.mt) : 0}`,
        `mq${i}w=${on ? f(r.w * dpr) : 0}`,
        `mq${i}h=${on ? f(r.h * dpr) : 0}`,
        `mq${i}r=${on ? f(r.r * dpr) : 0}`,
        `mq${i}a=${on ? (Math.round(r.a * 100) / 100).toString() : 0}`,
      );
    }
    parts.push(`mq_sigma=${(Math.round(14 * dpr * 10) / 10).toString()}`);
    return parts;
  }

  // ---------- Overlay commands ----------

  command(c: OverlayCommand) {
    const mpv = this.mpv;
    const ignore = () => undefined;
    // The controls can be there before mpv is. How the video is to begin counts from then on.
    switch (c.type) {
      case 'stop':
        return this.stop();
      case 'sub-lift':
        this.subLift = Math.max(0, Math.min(90, c.pct));
        return this.applySubPos();
      case 'toggle-pause':
        if (c.mediaKey && this.ready) return void this.playKey();
        this.setPaused(!this.state.paused);
        if (this.ready) void this.tellPaused(mpv!, this.state.paused);
        return;
      case 'chapter':
        return this.toChapter(c.by);
      case 'seek':
        return this.seekTo(c.to, true);
      case 'seek-rel':
        // mpv adds up the presses of a held key by itself.
        this.moves++;
        if (this.ready) this.skipped(this.state.position, this.state.position + c.by);
        // From a jump that isn't under way yet, mpv doesn't know where to count.
        if (this.ready && !this.asking) mpv!.command('seek', c.by, 'relative+exact').catch(ignore);
        else this.seekTo(this.state.position + c.by);
        return;
      case 'grab':
      case 'window':
        // In full screen there's nothing to move or size. The controls have none of it there, but may be a moment behind.
        return this.state.fullscreen ? undefined : this.opts.windows.act(c);
    }
    if (!mpv?.alive) return;
    switch (c.type) {
      case 'sub-hide':
        mpv.set('sub-visibility', !c.on).catch(ignore);
        break;
      case 'fullscreen':
        mpv.command('cycle', 'fullscreen').catch(ignore);
        break;
      case 'volume':
        mpv.set('volume', Math.max(0, Math.min(130, c.value))).catch(ignore);
        if (this.state.muted) mpv.set('mute', false).catch(ignore);
        break;
      case 'volume-rel':
        mpv.command('add', 'volume', c.by).catch(ignore);
        break;
      case 'toggle-mute':
        mpv.command('cycle', 'mute').catch(ignore);
        break;
      case 'aid':
        this.setTrack(mpv, 'audio', c.id);
        break;
      case 'sid':
        this.setTrack(mpv, 'sub', c.id);
        break;
      case 'quality':
        this.setQuality(c.quality);
        break;
      case 'cycle': {
        const list = this.state.tracks.filter((t) => t.type === c.prop);
        const next = trackAfter(list, this.cur?.asked?.[c.prop] ?? list.find((t) => t.selected)?.id);
        if (next === undefined) {
          if (!this.state.loading) this.notice(c.prop === 'sub' ? 'No subtitles' : 'Only one audio track');
          break;
        }
        this.setTrack(mpv, c.prop, next < 0 ? 'no' : next);
        this.notice(trackNotice(list, next));
        break;
      }
      case 'skip':
        this.skipSegment();
        break;
      case 'next':
        this.playNext();
        break;
      case 'stay':
        if (this.cur) this.cur.stay = true;
        this.pushState({ prompt: undefined });
        break;
      case 'stats':
        this.toggleStats();
        break;
      case 'picture-mode':
        this.opts.savePictureMode(c.mode);
        this.pushState({ pictureMode: this.pictureModeState() });
        this.applyShaders();
        break;
      case 'set':
        if (!(c.prop in PLAYER_DEFAULTS)) return;
        if (c.prop === 'sub-pos') {
          this.subPosBase = Number(c.value);
          this.applySubPos();
          this.keepProp(c.prop, c.value);
          break;
        }
        mpv.set(c.prop, c.value).catch(ignore);
        this.keepProp(c.prop, c.value);
        break;
      case 'reset':
        for (const p of c.props) {
          if (!(p in PLAYER_DEFAULTS)) continue;
          if (p === 'sub-pos') {
            this.subPosBase = PLAYER_DEFAULTS['sub-pos'];
            this.applySubPos();
            this.keepProp(p, undefined);
            continue;
          }
          mpv.set(p, PLAYER_DEFAULTS[p]).catch(ignore);
          this.keepProp(p, undefined);
        }
        break;
    }
  }

  /** Keeps what was set: for this movie or show, or for everything. Undefined is as usual. */
  private keepProp(prop: PlayerProp, value: unknown) {
    if (inLook(prop)) this.cur && this.opts.rememberTracks(keptUnder(this.cur.item), { look: { [prop]: value ?? PLAYER_DEFAULTS[prop] } });
    else if (REMEMBERED_PROPS.includes(prop)) this.opts.savePref(prop, value);
  }

  /** mpv stays for the next episode, or another title: its subtitles are as large and as high as they were left there. */
  private fitSubtitles(mpv: Mpv, item: any) {
    const props = propsFor({}, this.opts.trackMemory(keptUnder(item)));
    this.subPosBase = props['sub-pos'];
    this.applySubPos();
    mpv.set('sub-scale', props['sub-scale']).catch(() => undefined);
  }

  /** Shows whether it's paused, and tells the server. */
  private setPaused(paused: boolean) {
    if (this.state.paused === paused) return;
    this.jumped = true;
    this.pushState({ paused });
    if (this.ready && this.cur?.started) this.report('/Sessions/Playing/Progress', this.progressBody({ EventName: paused ? 'Pause' : 'Unpause' }));
  }

  /** Counts what mpv has been told about pausing, so an answer from before the last of it doesn't count. */
  private pauses = 0;
  private async tellPaused(mpv: Mpv, paused: boolean) {
    this.pauses++;
    await mpv.set('pause', paused).catch(() => undefined);
  }

  /**
   * mpv was paused or unpaused, perhaps by itself: Windows hands it the Play key of a keyboard. What
   * it says can be out of date by the time it's here, when it was told something else since, so it's
   * asked for how it is now.
   */
  private async askPaused() {
    const { mpv, pauses } = this;
    const paused = await mpv!.get<boolean>('pause').catch(() => undefined);
    if (paused === undefined || this.mpv !== mpv || this.pauses !== pauses || !this.ready || paused === this.state.paused) return;
    this.pausedItself = Date.now();
    this.setPaused(paused);
  }
  /** When mpv last paused or went on by itself: Windows told it to. */
  private pausedItself = 0;
  /**
   * The keyboard's Play key. Windows hands it to mpv's media session as well as to the window in front, up
   * to 70 ms later. If both acted on it, a press could count twice. So mpv's word stands, and the key is
   * ours only when nothing comes of it there (another player has Windows' ear, or there's no session yet).
   */
  private async playKey() {
    const { mpv } = this;
    const pressed = Date.now();
    if (pressed - this.pausedItself < PLAY_KEY_MS) return;
    await sleep(PLAY_KEY_MS);
    if (this.pausedItself < pressed && this.mpv === mpv) this.command({ type: 'toggle-pause' });
  }

  /** The statistics box, refreshed every second while it's shown. It stays for the next episode. */
  private toggleStats() {
    if (this.statsTimer) return this.hideStats();
    const tick = async () => {
      const lines = await this.statsLines();
      if (lines && this.statsTimer) this.pushState({ stats: lines });
    };
    this.statsTimer = setInterval(tick, 1000);
    void tick();
  }

  private hideStats() {
    clearInterval(this.statsTimer);
    this.statsTimer = undefined;
    this.pushState({ stats: undefined });
  }

  private async statsLines(): Promise<string[] | undefined> {
    const { mpv, cur: c } = this;
    if (!mpv || !c || !this.loaded) return undefined;
    const get = (name: string) => mpv.get<any>(name).catch(() => undefined);
    const [video, fps, decoder, screen, late, skipped] = await Promise.all(
      ['video-params', 'container-fps', 'hwdec-current', 'display-fps', 'frame-drop-count', 'decoder-frame-drop-count'].map(get),
    );
    if (this.cur !== c) return undefined;
    const stream = (type: string, index?: number) => (c.source.MediaStreams || []).find((x: any) => x.Type === type && (index === undefined || x.Index === index));
    const [vs, as] = [stream('Video'), stream('Audio', c.audioIndex)];
    // What mpv makes of it, by the name the file has for it.
    const hdr = { pq: 'HDR', hlg: 'HLG' }[video?.gamma as string];
    const range = hdr && (rangeName(vs) || hdr);
    const mode = this.pictureModeState();
    const smaller = c.stream?.converted && c.limit;
    const how = smaller ? convertedTo(smaller) : c.local ? 'The downloaded file' : 'Direct (the original file)';
    return [
      `Playback: ${how}${c.stream?.burnedIn ? ', subtitles burned in' : ''}`,
      `Picture: ${pictureLine(video && `${video.w}×${video.h}`, vs, !!smaller, { fps, range: range ?? '' })}`,
      `Shown at: ${[`${this.osd.w - this.osd.ml * 2}×${this.osd.h - this.osd.mt * 2}`, rateLine(screen, 'Hz')].filter(Boolean).join(' · ')}`,
      decoder && `Decoded by: ${decoder === 'no' ? 'The processor' : `The graphics card (${decoder})`}`,
      `Audio: ${as ? soundLine(as) : 'None'}`,
      `File: ${fileLine(c.source)}`,
      `Buffered ahead: ${Math.max(0, (this.state.bufferedTo ?? 0) - this.state.position).toFixed(1)} s`,
      `Dropped frames: ${(late ?? 0) + (skipped ?? 0)}`,
      this.drawing && `Drawn: ${this.drawing === 1 ? 'More lightly' : 'As lightly as possible'}, for this computer’s graphics`,
      mode && `Picture mode: ${pictureModeLine(mode)}`,
    ].filter(Boolean);
  }

  /** Moves to `to` seconds, or has it go on from there once it's open. `picked`: on the timeline (see jump). */
  private seekTo(to: number, picked = false) {
    const at = Math.max(0, Math.min(to, this.state.duration || Infinity));
    this.moves++;
    if (this.cur?.said && isOver(at, this.cur.said.until)) this.hush(this.cur);
    if (this.ready) void this.jump(at, picked);
    this.pushState({ position: at });
  }

  /**
   * Where it has to be loaded from anyway, it comes at a better quality, if the connection has become fast enough. A place
   * that was picked on the timeline comes from the key frame before it, which is there at once and is also what the
   * picture over the timeline shows. Going on from here never takes it back.
   */
  private async jump(at: number, picked: boolean) {
    const { cur: c, mpv, moves } = this;
    const { position } = this.state;
    const better = c?.limit && this.quality.better(c.req.session.server, c.source, c.limit);
    const quick = picked && c && this.quick(c) && (at < position || at > position + NEAR);
    if (better || quick) {
      this.asking++;
      const cache = await mpv!.get<any>('demuxer-cache-state').catch(() => undefined);
      this.asking--;
      // Meanwhile it was sent somewhere else.
      if (this.cur !== c || this.mpv !== mpv || !this.ready || this.moves !== moves) return;
      const here = cache?.['seekable-ranges']?.some((r: any) => at >= r.start && at <= r.end);
      if (!here && better) return void this.setLimit(c, better.limit, at);
      if (!here && quick) return mpv!.near(at, OPEN_MS).then(() => this.landed(c, mpv!, at, moves), () => undefined);
    }
    await mpv?.command('seek', at, 'absolute+exact').catch(() => undefined);
  }

  /** The video skips from one place to another. A little back is asking what they said there. */
  private skipped(from: number, to: number) {
    const c = this.cur;
    if (!c?.source) return;
    const on = c.said?.over ? undefined : c.said;
    const until = saidUntil(from, to, on?.until);
    if (until === undefined) return this.hush(c);
    if (on) return void (on.until = until);
    // For one that's in the file of a converted video the server would have to read all of that.
    const index = saidIn((c.source.MediaStreams || []) as StreamInfo[], c.audioIndex, c.subtitleIndex, (s) => !c.stream?.converted || (!!s.IsExternal && !isImageSub(s.Codec)));
    if (index !== undefined) c.said = { index, until };
  }

  /** mpv has got somewhere: where it skipped to, unless there was another jump before that. (Asked too early, it would look for the lines from there.) */
  private async showSaid() {
    const [{ cur: c, mpv }, said] = [this, this.cur?.said];
    if (!c || !mpv || !said || said.id !== undefined) return;
    const { converted } = c.stream ?? {};
    const mine = () => this.cur === c && c.said === said && !said.over && said.id === undefined;
    const at = await mpv.get<number>('time-pos').catch(() => undefined);
    if (!mine() || at === undefined || isOver(at, said.until)) return;
    if (converted && (await this.subtitleTrack(mpv, said.index)) === undefined) await this.addSubtitle(mpv, c, streamAt(c, said.index));
    const id = converted ? await this.subtitleTrack(mpv, said.index) : this.state.tracks.find((t) => t.type === 'sub' && this.streamIndex(c, t) === said.index)?.id;
    if (!mine()) return;
    if (id === undefined) return void (c.said = undefined);
    said.instead = converted ? await this.subtitleTrack(mpv, c.subtitleIndex ?? -1) : this.state.tracks.find((t) => t.type === 'sub' && t.selected)?.id;
    if (!mine()) return;
    said.id = id;
    await mpv.set('sid', id).catch(() => undefined);
  }

  /** What was said has shown for long enough, or something else is wanted. `next`: what shows instead of it, if not what did before. */
  private hush(c: Current, next?: number | 'no') {
    const { said } = c;
    if (!said || said.over) return;
    if (said.id === undefined) return void (c.said = undefined);
    // A converted video says nothing about its subtitles (track-list).
    if (c.stream?.converted) c.said = undefined;
    else said.over = true;
    if (next === undefined) this.mpv?.set('sid', said.instead ?? 'no').catch(() => undefined);
  }

  private toChapter(by: number) {
    const to = chapterFrom(this.state.chapters, this.state.position, by);
    if (to === undefined) return this.notice('Last chapter');
    this.seekTo(to);
    const name = chapterAt(this.state, to);
    if (name && this.state.chapters.length > 1) this.notice(name);
  }

  /**
   * Map mpv's selected audio/subtitle tracks back to Jellyfin stream indexes, so
   * progress reports (and the server's remembered choice) match what's playing.
   * Runs on every track-list change: menu picks and the A/S keys alike.
   */
  private syncSelection(report = true) {
    const c = this.cur;
    if (!c) return;
    const pick = (type: 'audio' | 'sub'): number | undefined => {
      if (!this.state.tracks.some((t) => t.type === type)) return undefined;
      const sel = this.state.tracks.find((t) => t.type === type && t.selected);
      return sel ? this.streamIndex(c, sel) : type === 'sub' ? -1 : undefined;
    };
    const audio = pick('audio');
    const sub = pick('sub');
    const audioChanged = audio !== undefined && audio !== c.audioIndex;
    const subChanged = sub !== undefined && sub !== c.subtitleIndex && !(sub < 0 && c.coming);
    if (audio !== undefined) c.audioIndex = audio;
    if (subChanged) c.subtitleIndex = sub;
    if (c.plays) Object.assign(c.plays, { audio: c.audioIndex, sub: c.subtitleIndex });
    if (report && (audioChanged || subChanged)) this.trackChanged(c, { audio: audioChanged, sub: subChanged });
  }

  /** The server's number for a track in the list on the screen. */
  private streamIndex(c: Current, t: TrackInfo): number | undefined {
    if (c.stream?.converted) return t.id;
    if (t.external) return externalIndex(t.src || '');
    const place = this.state.tracks.filter((x) => x.type === t.type && !x.external).indexOf(t);
    const kind = t.type === 'audio' ? 'Audio' : 'Subtitle';
    return ((c.source.MediaStreams || []) as any[]).filter((x) => x.Type === kind && !x.IsExternal)[place]?.Index;
  }

  /** A change during playback is the user's choice: the server hears of it, and it counts for the rest of the show. */
  private trackChanged(c: Current, which: { audio?: boolean; sub?: boolean }) {
    if (!c.started) return;
    this.report('/Sessions/Playing/Progress', this.progressBody({ EventName: which.sub ? 'SubtitleTrackChange' : 'AudioTrackChange' }));
    this.rememberTracks(c, which);
  }

  /** Another sound or subtitle, by its number in the list on the screen, or none. */
  private setTrack(mpv: Mpv, type: 'audio' | 'sub', id: number | 'no') {
    const c = this.cur;
    const said = c?.said;
    if (c && said) {
      if (type === 'audio' || c.stream?.converted) this.hush(c);
      else if (said.id !== id) this.hush(c, id);
      else {
        // The one that shows for a moment, which now stays.
        c.said = undefined;
        if (!said.over) {
          this.pushState({ tracks: this.state.tracks.map((t) => (t.type === 'sub' ? { ...t, selected: t.id === id } : t)) });
          return this.syncSelection();
        }
      }
    }
    // mpv goes from one to the other by itself in a file that has them all, and says so (syncSelection).
    if (!c || (this.loaded && !c.stream?.converted)) {
      // None is what mpv shows already, while the first one is on its way.
      if (type === 'sub' && id === 'no' && c?.coming) {
        c.coming = undefined;
        this.syncSelection();
      }
      const asked = id === 'no' ? -1 : id;
      if (c) c.asked = { ...c.asked, [type]: asked };
      return void mpv.set(type === 'sub' ? 'sid' : 'aid', id).catch(() => {
        if (c?.asked?.[type] === asked) delete c.asked[type];
      });
    }
    const track = this.state.tracks.find((t) => t.type === type && t.id === id);
    const index = track ? this.streamIndex(c, track) : -1;
    if (index === undefined || (type === 'audio' && !track) || index === (type === 'audio' ? c.audioIndex : (c.subtitleIndex ?? -1))) return;
    if (type === 'audio') c.audioIndex = index;
    else c.subtitleIndex = index;
    this.pushState({ tracks: this.state.tracks.map((t) => (t.type === type ? { ...t, selected: t === track } : t)) });
    this.trackChanged(c, { [type]: true });
    // The server puts the sound into it, and subtitles that are pictures.
    if (type === 'audio' || !this.loaded || c.stream?.burnedIn || isImageSub(streamAt(c, index)?.Codec)) return void this.reopen(c);
    if (c.plays) c.plays.sub = index;
    void this.showSubtitle(mpv, c);
  }

  /** Saves the current audio and/or subtitle track of an episode as the choice for its show. */
  private rememberTracks(c: Current, which: { audio?: boolean; sub?: boolean }) {
    if (c.item.Type !== 'Episode' || !c.item.SeriesId) return;
    const streams = c.source.MediaStreams || [];
    const patch = {
      audio: which.audio ? audioChoice(streams, c.audioIndex) : undefined,
      sub: which.sub ? subChoice(streams, c.subtitleIndex) : undefined,
    };
    if (patch.audio || patch.sub) this.opts.rememberTracks(c.item.SeriesId, patch);
  }

  // ---------- Playing ----------

  /** Throws Superseded once this play() has been closed or overtaken; asked after everything it waits for. */
  private still(seq: number) {
    if (seq !== this.playSeq) throw new Superseded();
  }

  /** The controls' state a video starts from. The running mpv's volume, window and settings carry over. */
  private freshState(req: PlayRequest): OverlayState {
    const on = !!this.mpv?.alive;
    const volume = this.opts.volume();
    return {
      ...blankState(),
      volume: on ? this.state.volume : volume.level,
      muted: on ? this.state.muted : volume.muted,
      fullscreen: on ? this.state.fullscreen : this.opts.fullscreen(),
      window: this.state.window,
      veil: this.state.veil,
      props: this.state.props,
      stats: this.state.stats,
      glass: this.shaders.glass,
      pictureMode: this.pictureModeState(),
      position: (req.startTicks ?? 0) / TICKS,
    };
  }

  async play(req: PlayRequest): Promise<void> {
    const seq = ++this.playSeq;
    // The server hears that the last video stopped in the background; this one doesn't wait for its answer.
    void this.reportStopped();
    this.freeConverter();
    // The last video stops where it is, and the controls already show what's known about this one.
    this.letGo();
    this.cur = undefined;
    this.thumbs = undefined;
    if (this.mpv) void this.tellPaused(this.mpv, true);
    const p = req.preview;
    this.state = { ...this.freshState(req), title: p?.title ?? '', subtitle: p?.subtitle, duration: p?.duration ?? 0 };
    this.pushState({});
    // The player comes up while the server is asked about the video.
    this.ensureMpv().catch(() => undefined); // looked at in start()

    // A downloaded title plays from this computer, with or without the server.
    let local = (await this.opts.local?.(req.itemId)) ?? undefined;
    const ofCopy = local && inCopy(local.entry, req);
    // Tracks picked by hand that a smaller copy doesn't have come from the server, if it answers.
    if (local && !ofCopy && (await this.getItem(req.session, req.itemId).catch(() => undefined))) local = undefined;
    this.still(seq);
    if (local) {
      req = ofCopy ?? inCopy(local.entry, { ...req, remember: undefined })!;
      const { item } = local.entry;
      const c = this.choose(req, item, item.MediaSources?.find((m: any) => m.Id === local.entry.sourceId), undefined, local);
      void this.freshen(c);
      return this.start(seq, c);
    }
    const [item, info] = await Promise.all(this.look(req, 'take'));
    this.still(seq);
    return this.start(seq, this.choose(req, item, sourceIn(req, item, info), info?.PlaySessionId));
  }

  /**
   * Has what a video needs from the server here before it's played: the pointer rests on Play, or the
   * episode before it is about to end. play() finds it then.
   */
  async prepare(req: PlayRequest): Promise<void> {
    try {
      if (await this.opts.local?.(req.itemId)) return;
      const [item, info] = await Promise.all(this.look(req, 'get'));
      const c = this.choose(req, item, sourceIn(req, item, info));
      if (c.limit) await this.askSmaller(c, c.limit, 'get');
    } catch {
      // What's wrong is said once it's played.
    }
  }

  /** The video's details, and its file as the server has it: asked for ahead ("get"), or to play it now ("take"). */
  private look(req: PlayRequest, how: 'get' | 'take'): [Promise<any>, Promise<any>] {
    const { session: s, itemId } = req;
    const of = `${s.userId} ${itemId}`;
    const ask = () =>
      this.api(s, `/Items/${itemId}/PlaybackInfo?userId=${s.userId}`, {
        method: 'POST',
        body: JSON.stringify({
          UserId: s.userId,
          MediaSourceId: req.mediaSourceId,
          StartTimeTicks: 0,
          IsPlayback: true,
          AutoOpenLiveStream: true,
          EnableDirectPlay: true,
          EnableDirectStream: true,
          EnableTranscoding: false,
          AllowVideoStreamCopy: true,
          AllowAudioStreamCopy: true,
          DeviceProfile: AS_IT_IS,
        }),
      });
    return [knows(req) ? Promise.resolve(req.item) : this.early[how](of, () => this.getItem(s, itemId)), this.early[how](`${of} ${req.mediaSourceId}`, ask)];
  }

  /** A downloaded title plays with the details saved with it. The server may know more by now, such as its chapters. */
  private async freshen(c: Current) {
    const fresh = await this.getItem(c.req.session, c.item.Id).catch(() => undefined);
    if (!fresh || this.cur !== c) return;
    // The file's streams are the downloaded file's, whatever the server has now.
    c.item = { ...fresh, MediaSources: c.item.MediaSources };
    // The chapters in the file count for more, once it's open.
    this.pushState({ ...titles(c.item), ...(!this.state.chapters.length && chaptersOf(c.item)) });
  }

  /** What plays of a title: this file of it, with these tracks, and no larger than that. */
  private choose(req: PlayRequest, item: any, source: any, playSessionId?: string, local?: LocalMedia): Current {
    const s = req.session;
    if (!source) throw new Error('This item has no playable media.');
    const url = local
      ? local.path
      : source.IsRemote && /^https?:/i.test(source.Path || '')
        ? source.Path
        : `${s.server}/Videos/${item.Id}/stream?static=true&mediaSourceId=${encodeURIComponent(source.Id)}` +
          `&deviceId=${encodeURIComponent(this.opts.deviceId())}` +
          (playSessionId ? `&playSessionId=${playSessionId}` : '');

    return {
      req,
      item,
      source,
      file: { url, session: playSessionId },
      limit: local ? undefined : this.quality.limitFor(s.server, source),
      local,
      ...firstTracks(req, source, item.Type === 'Episode' && item.SeriesId ? this.opts.trackMemory(item.SeriesId) : undefined),
      started: false,
      segments: [],
      skip: this.opts.skipPrefs?.() ?? {},
      skipped: new Set(),
    };
  }

  private async start(seq: number, cur: Current): Promise<void> {
    const { req, item, source } = cur;
    this.cur = cur;

    const tp = trickplayFor(item, source.Id);
    this.thumbs = tp && {
      itemId: item.Id,
      sourceId: tp.sourceId,
      width: tp.width,
      sheetCount: Math.ceil(tp.view.count / (tp.view.cols * tp.view.rows)),
      sheets: new Map(),
    };

    // Paused or moved while the server was asked: that's how it starts.
    const { position, paused } = this.state;
    this.state = {
      ...this.freshState(req),
      position,
      paused,
      ...titles(item),
      duration: (item.RunTimeTicks ?? 0) / TICKS,
      ...chaptersOf(item),
      ...this.atQuality(cur),
      trickplay: tp && { ...tp.view, url: `${THUMBS_SCHEME}://sheet/{sheet}.jpg?item=${encodeURIComponent(item.Id)}` },
    };
    this.pushState({});

    // Segments + next episode load in the background; they're not needed to start.
    void this.loadExtras(cur);

    let mpv: Mpv;
    let file: number;
    let at: number;
    const { moves } = this;
    try {
      mpv = await this.ensureMpv();
      this.still(seq);
      this.fitSubtitles(mpv, item);
      // Known once mpv is there, or kept from the one that played the last video.
      this.applyShaders();
      this.pushState({ glass: this.shaders.glass, pictureMode: this.pictureModeState() });
      at = this.state.position;
      file = await this.load(cur, mpv, at);
    } catch (e) {
      this.still(seq); // closed or overtaken: mpv going away isn't an error then
      throw e;
    }

    this.goesOn(cur, mpv, file, at);
    if (this.quick(cur)) void mpv.drawn(file, OPEN_MS).then(() => this.landed(cur, mpv, at, moves), () => undefined);
  }

  /** Whether it's read from the server as it is: then another place than a key frame takes loading all from the one before it. */
  private quick(c: Current) {
    return !c.limit && /^https?:/.test(c.file.url);
  }

  /** A key frame was gone to. In a few films they're so far apart that it isn't what was meant: then it's the place itself. */
  private async landed(c: Current, mpv: Mpv, at: number, moves: number) {
    const now = await mpv.get<number>('time-pos').catch(() => undefined);
    if (typeof now !== 'number' || now > at - NEAR || this.cur !== c || this.moves !== moves || !this.ready) return;
    await mpv.command('seek', at, 'absolute+exact').catch(() => undefined);
  }

  /** The video is open and goes on from `at` seconds. The first time, the server and the app hear that it plays. */
  private goesOn(c: Current, mpv: Mpv, file: number, at: number) {
    const first = !c.started;
    c.started = true;
    if (first) {
      // Tracks picked by hand on the detail page become the show's choice.
      if (c.req.remember) this.rememberTracks(c, c.req.remember);
      void this.report('/Sessions/Playing', this.progressBody());
    }
    this.goOn(mpv, at);
    // The artwork stays until mpv has drawn something to fade into.
    const { loads } = this;
    const showing = () => this.cur === c && this.loads === loads && this.pushState({ opening: false });
    void mpv.drawn(file, OPEN_MS).then(showing, showing);
    void (c.stream?.converted ? this.showSubtitle(mpv, c) : this.addOtherSubtitles(mpv, c));
    if (!first) return;
    clearInterval(this.progressTimer);
    this.progressTimer = setInterval(() => {
      if (this.cur?.started) this.report('/Sessions/Playing/Progress', this.progressBody({ EventName: 'TimeUpdate' }));
    }, 10_000);
    clearInterval(this.lookTimer);
    this.lookTimer = setInterval(() => {
      void this.keepUp(c, mpv);
      this.lookAhead(c);
    }, LOOK.ms);
    this.opts.emit({ type: 'started', itemId: c.item.Id, title: titles(c.item).title });
  }

  /**
   * Opens the video at `at` seconds, paused, with its quality, sound and subtitles as they're chosen. Resolves to the
   * file's number in mpv. When they're chosen anew meanwhile, another load takes its place.
   */
  private async load(c: Current, mpv: Mpv, at: number): Promise<number> {
    const n = ++this.loads;
    const still = () => {
      if (this.cur !== c || this.mpv !== mpv || this.loads !== n) throw new Superseded();
    };
    this.loaded = this.seeking = this.starved = this.atEnd = false;
    clearTimeout(this.stallTimer);
    // Paused: it would begin with mpv's own choice of sound and subtitles.
    await this.tellPaused(mpv, true);
    still();
    this.freeConverter();
    const { title, subtitle } = titles(c.item);
    const options: Record<string, string> = { 'force-media-title': subtitle ? `${title} · ${subtitle}` : title };
    if (at > 0) options.start = String(at);
    // One that begins begins at a key frame. The place it was at comes back exactly.
    if (at > 0 && !c.plays && this.quick(c)) options['hr-seek'] = 'no';
    let file: number | undefined;
    while (file === undefined) {
      try {
        const stream = await this.streamFor(c);
        still();
        await this.signIn(mpv, c, stream.url);
        still();
        file = await mpv.open(stream.url, options, OPEN_MS).catch((e) => {
          throw new Error(`The video couldn’t be opened (${e.message}).`);
        });
        still();
        c.stream = stream;
      } catch (e) {
        still();
        // Nothing has played yet, and it's only something smaller that can't be had: the file as it is, then.
        const smaller = c.limit && !c.plays && (await answers(c.req.session.server));
        still();
        if (!smaller) throw e;
        this.playWhole(c);
      }
    }
    await this.applyTracks(mpv, c);
    still();
    const now = await Promise.all(ABOUT_THE_VIDEO.map((p) => mpv.get(p).catch(() => undefined)));
    still();
    this.loaded = true;
    c.plays = { audio: c.audioIndex, sub: c.subtitleIndex, limit: c.limit, picked: this.quality.picked };
    this.quality.opened();
    this.moved();
    if (c.stream!.converted) this.pushState({ tracks: sourceTracks(c.source, c.audioIndex, c.subtitleIndex) });
    ABOUT_THE_VIDEO.forEach((p, i) => this.onVideoProp(p, now[i], true));
    return file;
  }

  /**
   * What mpv says of who we are when it loads something from there on. The token goes in a header so it never appears in
   * the URL. Jellyfin 12 accepts only the Authorization header (or an ApiKey parameter); X-Emby-Token is refused. Sent as
   * a one-item list so mpv doesn't split the value on commas or read its quotes. A title's file can be on another server
   * (a link that's kept in the library): that one isn't told.
   */
  private signIn(mpv: Mpv, c: Current, url: string) {
    const s = c.req.session;
    return mpv.set('http-header-fields', onServer(url, s.server) ? [`Authorization: MediaBrowser Token="${s.token}"`] : []);
  }

  /** The file as it is, or what the server makes of it to keep to the limit. */
  private async streamFor(c: Current): Promise<Stream> {
    if (!c.limit) return c.file;
    const info = await this.askSmaller(c, c.limit, 'take');
    const made = ((info?.MediaSources || []) as any[]).find((m) => m.Id === c.source.Id)?.TranscodingUrl;
    if (made) return { url: c.req.session.server + made, session: info.PlaySessionId, converted: true, burnedIn: isImageSub(streamAt(c, c.subtitleIndex)?.Codec) };
    // The server doesn't convert, or not for this account.
    this.playWhole(c);
    return c.file;
  }

  /** How the server would make it to keep to the limit. */
  private askSmaller(c: Current, limit: Limit, how: 'get' | 'take'): Promise<any> {
    const s = c.req.session;
    const body = JSON.stringify({
      UserId: s.userId,
      MediaSourceId: c.source.Id,
      AudioStreamIndex: c.audioIndex,
      SubtitleStreamIndex: c.subtitleIndex ?? -1,
      StartTimeTicks: 0,
      IsPlayback: true,
      AutoOpenLiveStream: true,
      EnableDirectPlay: false,
      EnableDirectStream: true,
      EnableTranscoding: true,
      AllowVideoStreamCopy: true,
      AllowAudioStreamCopy: true,
      MaxStreamingBitrate: limit.bitrate,
      DeviceProfile: within(TO_CONVERT, limit),
    });
    return this.early[how](c.item.Id + body, () => this.api(s, `/Items/${c.item.Id}/PlaybackInfo?userId=${s.userId}`, { method: 'POST', body }));
  }

  private playWhole(c: Current) {
    c.limit = undefined;
    c.whole = true;
    this.pushState(this.atQuality(c));
    // Auto says nothing of what it tries at the start, but it has said that it's switching when something played before.
    if (this.quality.chosen !== 'auto' || c.plays) this.notice(NOT_CONVERTED);
  }

  /** Opens the video again where it is, or at `at` seconds: at another quality, or with a track that what's open doesn't have. */
  private async reopen(c: Current, at = this.state.position): Promise<void> {
    const { mpv } = this;
    if (!mpv?.alive) return; // it isn't there yet, and opens the video with what's chosen by then
    this.lost = undefined;
    this.pushState({ position: at, buffering: true, status: undefined, prompt: undefined });
    const loading = this.load(c, mpv, at);
    const { loads } = this;
    try {
      this.goesOn(c, mpv, await loading, at);
    } catch (e: any) {
      if (e instanceof Superseded) return;
      const there = await answers(c.req.session.server);
      if (this.cur !== c || this.loads !== loads) return;
      const why = e?.message || String(e);
      if (!there && c.started) return void this.reconnect(c, false);
      if (!this.undo(c)) return this.fail(why);
      this.notice(`Couldn’t switch. ${why}`);
      return this.reopen(c);
    }
  }

  /** Back to the sound, the subtitles and the quality from before the ones just chosen. False when it isn't about those. */
  private undo(c: Current): boolean {
    const was = c.plays;
    c.plays = undefined;
    const [audio, sub] = [was?.audio !== c.audioIndex, (was?.sub ?? -1) !== (c.subtitleIndex ?? -1)];
    if (!was || !(audio || sub || was.limit !== c.limit)) return false;
    c.audioIndex = was.audio;
    c.subtitleIndex = was.sub;
    c.limit = was.limit;
    this.quality.picked = was.picked;
    this.pushState(this.atQuality(c));
    this.rememberTracks(c, { audio, sub });
    return true;
  }

  /**
   * Serves a thumbnail sheet of the playing item to the overlay (marquee-thumbs://sheet/N.jpg?item=ID).
   * The main process fetches it with the sign-in token, so the token never reaches the overlay or a URL.
   */
  async thumbnailSheet(url: string): Promise<Response> {
    const c = this.cur;
    const t = this.thumbs;
    const u = new URL(url);
    const n = Number(/^\/(\d+)\.jpg$/.exec(u.pathname)?.[1]);
    if (!c || !t || u.searchParams.get('item') !== t.itemId || !Number.isInteger(n) || n < 0 || n >= t.sheetCount)
      return new Response(null, { status: 404 });
    let sheet = t.sheets.get(n);
    if (!sheet) {
      const s = c.req.session;
      const res = await fetch(
        `${s.server}/Videos/${t.itemId}/TrickPlay/${t.width}/${n}.jpg?mediaSourceId=${encodeURIComponent(t.sourceId)}`,
        { headers: { Authorization: this.authHeader(s) }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
      ).catch(() => undefined);
      if (!res?.ok) return new Response(null, { status: res?.status || 502 });
      sheet = { type: res.headers.get('content-type') || 'image/jpeg', body: await res.arrayBuffer() };
      t.sheets.set(n, sheet);
    }
    return new Response(sheet.body, { headers: { 'Content-Type': sheet.type } });
  }

  /** Dev-only: play a URL without Jellyfin, to preview the player UI (MARQUEE_TEST_URL). */
  async playTest(url: string, title: string) {
    this.state = { ...blankState(), loading: true, title, subtitle: 'Player preview' };
    const mpv = await this.ensureMpv();
    this.state.glass = this.shaders.glass;
    this.state.pictureMode = this.pictureModeState();
    this.applyShaders();
    this.pushState({});
    await mpv.open(url, { 'force-media-title': title }, OPEN_MS);
    this.loaded = true;
    this.goOn(mpv, 0);
    this.pushState({ opening: false });
  }

  /** Gives mpv a subtitle that's beside the video rather than in it. */
  private async addSubtitle(mpv: Mpv, c: Current, sub: any) {
    // A download's subtitles are beside it (subtitle-<index>.srt); ones that didn't come stay on the server.
    const saved = c.local?.subtitles.find((x) => x.index === sub.Index);
    const url = saved ? saved.path : `${c.req.session.server}/Videos/${c.item.Id}/${c.source.Id}/Subtitles/${sub.Index}/0/Stream.${subtitleExt(sub)}`;
    if (!saved) await this.signIn(mpv, c, url).catch(() => undefined);
    // The server may have to read it out of the video first: that takes it minutes with a large one.
    await mpv.send(['sub-add', url, 'auto', sub.Title || '', sub.Language || ''], true).catch(() => undefined);
  }

  /** mpv's number for a subtitle it was given. */
  private async subtitleTrack(mpv: Mpv, index: number): Promise<number | undefined> {
    const tracks = (await mpv.get<any[]>('track-list').catch(() => undefined)) ?? [];
    return tracks.find((t) => t.type === 'sub' && t.external && externalIndex(String(t['external-filename'] || '')) === index)?.id;
  }

  /** The chosen subtitle where it isn't in the video that's open: it comes beside it, unless it's in the picture already. Resolves to whether it's shown. */
  private async showSubtitle(mpv: Mpv, c: Current): Promise<boolean> {
    const [index, { loads }] = [c.subtitleIndex ?? -1, this];
    const wanted = () => this.cur === c && this.mpv === mpv && this.loads === loads && (c.subtitleIndex ?? -1) === index;
    await mpv.set('sid', 'no').catch(() => undefined);
    const sub = streamAt(c, index);
    if (!sub || (c.stream?.converted && isImageSub(sub.Codec)) || !wanted()) return false;
    let track = await this.subtitleTrack(mpv, index);
    if (track === undefined) {
      const slow = setTimeout(() => wanted() && this.notice('Loading subtitles…'), SLOW_SUBTITLES_MS);
      await this.addSubtitle(mpv, c, sub);
      clearTimeout(slow);
      track = await this.subtitleTrack(mpv, index);
    }
    if (!wanted()) return false;
    if (track !== undefined) return mpv.set('sid', track).then(() => true, () => false);
    this.notice('Couldn’t load those subtitles');
    return false;
  }

  /** The subtitle files that weren't chosen, for the Subtitles tab: fetched once the video plays, which doesn't wait for them. */
  private async addOtherSubtitles(mpv: Mpv, c: Current) {
    await c.coming;
    for (const sub of (c.source.MediaStreams || []) as any[]) {
      if (sub.Type !== 'Subtitle' || !sub.IsExternal || sub.Index === c.firstSubtitle) continue;
      if (this.cur !== c || !mpv.alive) return;
      await this.addSubtitle(mpv, c, sub);
    }
  }

  /** Has mpv play the chosen sound and show the chosen subtitle. */
  private async applyTracks(mpv: Mpv, c: Current) {
    if (c.stream?.converted) {
      // The server put the chosen sound into it, alone. mpv would look for the number it had in the file before.
      const sound = ((await mpv.get<any[]>('track-list').catch(() => undefined)) ?? []).find((t) => t.type === 'audio');
      if (sound) await mpv.set('aid', sound.id).catch(() => undefined);
      return void (await mpv.set('sid', 'no').catch(() => undefined));
    }
    const tracks = (await mpv.get<any[]>('track-list').catch(() => undefined)) ?? [];
    /** mpv's number for one that's in the file: they're in the same order there as the server has them. */
    const numberOf = (kind: 'Audio' | 'Subtitle', type: 'audio' | 'sub', index?: number) => {
      const place = ((c.source.MediaStreams || []) as any[]).filter((x) => x.Type === kind && !x.IsExternal).findIndex((x) => x.Index === index);
      return tracks.filter((t) => t.type === type && !t.external)[place]?.id;
    };
    const sound = numberOf('Audio', 'audio', c.audioIndex);
    if (sound) await mpv.set('aid', sound).catch(() => undefined);

    c.firstSubtitle = c.subtitleIndex;
    if (streamAt(c, c.subtitleIndex)?.IsExternal) return this.fetchSubtitle(mpv, c);
    const subtitle = (c.subtitleIndex ?? -1) < 0 ? 'no' : numberOf('Subtitle', 'sub', c.subtitleIndex);
    if (subtitle) await mpv.set('sid', subtitle).catch(() => undefined);
  }

  /** The chosen subtitle is a file of its own. The video waits a moment for it, so they start together, and no longer. */
  private async fetchSubtitle(mpv: Mpv, c: Current) {
    const coming = (c.coming = this.showSubtitle(mpv, c).then((shown) => {
      if (c.coming !== coming) return;
      c.coming = undefined;
      if (!shown && this.cur === c && this.loaded) this.syncSelection(false);
    }));
    await Promise.race([coming, sleep(WITH_SUBTITLES_MS)]);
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
      const eps = await this.api(
        s,
        `/Shows/${c.item.SeriesId}/Episodes?userId=${s.userId}&startItemId=${c.item.Id}&limit=2&isMissing=false&fields=MediaSources`,
      );
      next = (eps?.Items || [])[1];
    } catch {
      // Offline: the next episode that's downloaded, if there is one.
      next = this.opts.nextDownloaded?.(c.item);
    }
    if (!followsOn(c.item, next)) return;
    c.next = next;
    if (this.cur === c) this.pushState({ hasNext: true });
  }

  /** A short note over the video, shown once. */
  private notice(text: string) {
    this.pushState({ notice: noteOf(text) });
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
        this.seekTo(act.seg.end);
        this.notice(skippedLabel(act.seg.type));
      } else if (act.kind === 'auto-next' && !c.stay) {
        c.skipped.add(segmentKey(act.seg));
        this.playNext();
      } else if (act.kind === 'button') prompt = { kind: 'skip', label: skipLabel(act.seg.type) };
      else if (act.kind === 'next' && c.next && !c.stay) {
        const n = c.next;
        prompt = {
          kind: 'next',
          title: n.Name || '',
          code: n.ParentIndexNumber != null && n.IndexNumber != null ? `S${n.ParentIndexNumber} · E${n.IndexNumber}` : '',
          image: n.ImageTags?.Primary
            ? `${c.req.session.server}/Items/${n.Id}/Images/Primary?maxWidth=480&tag=${n.ImageTags.Primary}`
            : undefined,
          auto: this.opts.autoplayNext(),
        };
      }
    }
    if (JSON.stringify(prompt) !== JSON.stringify(this.state.prompt)) this.pushState({ prompt });
  }

  /** The Skip button (or its key): to the end of the segment playing now, or on to the next episode. */
  private skipSegment() {
    const c = this.cur;
    if (!c) return;
    const act = this.segmentNow(c);
    if (act.kind === 'button') {
      this.seekTo(act.seg.end);
      this.pushState({ prompt: undefined });
    } else if (act.kind === 'next') this.playNext();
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
      if (e instanceof Superseded) return;
      this.fail(e?.message || String(e), next.Id);
    }
  }
}

const streamAt = (c: Current, index: number | undefined) => ((c.source.MediaStreams || []) as any[]).find((x) => x.Index === index);

/** A track in mpv's list, as the controls show it. */
function toTrack(t: any): TrackInfo {
  return {
    id: t.id,
    type: t.type,
    title: t.title,
    lang: t.lang,
    codec: t.codec,
    profile: t['codec-profile'],
    channels: t['demux-channel-count'],
    external: !!t.external,
    selected: !!t.selected,
    forced: !!t.forced,
    sdh: !!t['hearing-impaired'],
    src: t['external-filename'] || undefined,
  };
}

/** The Jellyfin stream index of an external subtitle mpv loaded: from the server's address, or a download's subtitle-<index> file. */
function externalIndex(src: string): number | undefined {
  const m = /\/Subtitles\/(\d+)\/|[\\/]subtitle-(\d+)\.\w+$/.exec(src);
  return m ? Number(m[1] ?? m[2]) : undefined;
}

/** The form to ask for a subtitle in: its own, if it's a file or styled. The server gives the rest of what's in a video as SRT. */
function subtitleExt(sub: any) {
  const c = (sub.Codec || 'srt').toLowerCase();
  if (c === 'subrip' || (!sub.IsExternal && c !== 'ass' && c !== 'ssa')) return 'srt';
  return c === 'webvtt' ? 'vtt' : c;
}
