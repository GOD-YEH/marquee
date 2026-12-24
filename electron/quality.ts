// How much of the connection a video may take (docs/STANDARDS.md §8 "Quality"): its file as it is, or a smaller one that
// the server makes from it while it plays. Plain functions with no Electron or DOM imports, shared by the pages and both
// players. Android has the same rules in core/Quality.kt.
import { codecName, sizeName } from './names';
import type { QualityState } from './types';

/** `auto`: the file as it is, and less once the connection doesn't keep up with it. A number: at most so many bits a second. */
export type Quality = 'auto' | 'original' | number;

/** What the server keeps to when it makes a smaller one: bits a second, and the size that a picture of any shape fits in. */
export interface Limit {
  bitrate: number;
  width: number;
  height: number;
}

/** From the best down. Jellyfin goes by the bitrate for the size as well, so each of these has enough for its own. */
export const LIMITS: Limit[] = [
  { bitrate: 40_000_000, width: 3840, height: 2160 },
  { bitrate: 20_000_000, width: 1920, height: 1080 },
  { bitrate: 10_000_000, width: 1920, height: 1080 },
  { bitrate: 4_000_000, width: 1280, height: 720 },
  { bitrate: 1_500_000, width: 854, height: 480 },
  { bitrate: 700_000, width: 640, height: 360 },
];

/** The limit that's chosen. One that another version of Marquee saved counts as the next smaller one here. */
export const limitOf = (q: Quality | undefined): Limit | undefined =>
  typeof q === 'number' ? (LIMITS.find((l) => l.bitrate <= q) ?? LIMITS[LIMITS.length - 1]) : undefined;

/** "1080p" */
export const limitName = (l: Limit) => (l.height >= 2160 ? '4K' : `${l.height}p`);
/** "52 Mbps", "1.5 Mbps" */
export const rateName = (bits: number) => `${bits >= 9_950_000 ? Math.round(bits / 1e6) : Math.round(bits / 1e5) / 10} Mbps`;
/** "1080p · 10 Mbps", for a list where there's no room beside it. */
export const qualityName = (q: Quality): string => {
  const l = limitOf(q);
  return l ? `${limitName(l)} · ${rateName(l.bitrate)}` : q === 'auto' ? 'Auto' : 'Original';
};
/** What the player says when a server can't make a smaller one, when Auto comes down, and in the statistics. */
export const NOT_CONVERTED = 'Your server can’t convert this video, so it plays as it is';
export const comingDown = (l: Limit) => `Switching to ${limitName(l)} for your connection`;
export const convertedTo = (l: Limit) => `Converted by the server to ${limitName(l)}, at most ${rateName(l.bitrate)}`;
/** Everything there is to choose from, for Settings. */
export const QUALITIES: Quality[] = ['auto', 'original', ...LIMITS.map((l) => l.bitrate)];
/** What was saved, as one of those. */
export const savedQuality = (q: unknown): Quality => (typeof q === 'number' ? limitOf(q)!.bitrate : q === 'original' ? q : 'auto');

const pictureOf = (source: any) => (source?.MediaStreams || []).find((x: any) => x.Type === 'Video');

/** Bits a second of a file as it is: what the server says, or else its size over its length. Undefined when neither is known. */
export function bitrateOf(source: any): number | undefined {
  if (source?.Bitrate > 0) return source.Bitrate;
  return source?.Size > 0 && source.RunTimeTicks > 0 ? (source.Size * 8) / (source.RunTimeTicks / 10_000_000) : undefined;
}

/** The smaller ones there are for a file: less than it takes as it is, and no larger than its picture. */
export function limitsFor(source: any): Limit[] {
  const v = pictureOf(source);
  const bits = bitrateOf(source) ?? Infinity;
  // The smallest size that its picture fits in, whatever its shape.
  const own = LIMITS.filter((l) => (v?.Width ?? 0) <= l.width && (v?.Height ?? 0) <= l.height).pop() ?? LIMITS[0];
  const most = v?.Width > 0 && v.Height > 0 ? own.width : Infinity;
  return LIMITS.filter((l) => l.width <= most && l.bitrate < bits);
}

/** "4K HEVC · 52 Mbps": the file as it is. */
export function fileName(source: any): string {
  const v = pictureOf(source);
  const bits = bitrateOf(source);
  return [[sizeName(v?.Width), codecName(v?.Codec)].filter(Boolean).join(' '), bits && rateName(bits)].filter(Boolean).join(' · ');
}

/** What the server is told it can send (Jellyfin's DeviceProfile), with nothing above `limit`. */
export function within<P extends object>(profile: P, limit: Limit | undefined): P {
  if (!limit) return profile;
  const most = (Property: string, n: number) => ({ Condition: 'LessThanEqual', Property, Value: String(n), IsRequired: false });
  return {
    ...profile,
    MaxStreamingBitrate: limit.bitrate,
    MaxStaticBitrate: limit.bitrate,
    CodecProfiles: [...((profile as { CodecProfiles?: unknown[] }).CodecProfiles ?? []), { Type: 'Video', Conditions: [most('Width', limit.width), most('Height', limit.height)] }],
  };
}

// ---------- Auto ----------

/** Not all of what a connection carries: it has worse moments, and so has a film. */
const SHARE = 0.85;

/** What Auto comes down to from `bits` a second, over a connection that carries `speed`: the best that fits, and less than now in any case. */
export function lower(limits: Limit[], bits: number, speed: number): Limit | undefined {
  const less = limits.filter((l) => l.bitrate < bits);
  return less.find((l) => l.bitrate <= speed * SHARE) ?? less[less.length - 1];
}

/** What Auto starts with, over a connection whose `speed` is known from the video before: undefined for the file as it is. */
export function startsWith(source: any, speed: number | undefined): Limit | undefined {
  const bits = bitrateOf(source);
  return speed && bits && bits > speed * SHARE ? lower(limitsFor(source), bits, speed) : undefined;
}

/** A connection that has brought less than the video takes, for so many seconds, won't keep up: the first wait is enough to say so. */
const SURE = 4;
/** One that brings enough and still leaves the video waiting, so many seconds of a minute: the server is too slow with it. */
const DRY = { most: 6, within: 60 };
/** After a jump there's always a wait: it doesn't count until the video has gone on, or this many seconds later. */
const SETTLING = 10;

/**
 * Whether a connection keeps up with the video, asked once a second while it plays. When it doesn't, the answer is how
 * many bits a second it carries, for `lower`.
 */
export class KeepingUp {
  private second = 0;
  private settling = SETTLING;
  /** What came in each of the last seconds, in bits. */
  private came: number[] = [];
  /** The seconds it stood still in. */
  private dry: number[] = [];

  /** It was opened, or moved to another place: everything starts again. */
  jumped() {
    this.settling = this.second + SETTLING;
    this.came = [];
    this.dry = [];
  }

  /**
   * `waiting`: it stood still for the last second. `came`: what came in it, or `least` so much. `takes`: what a second
   * of the video takes.
   */
  tick(waiting: boolean, came: number, takes: number, least = false): number | undefined {
    const now = ++this.second;
    // It counts from the first of it on: until then the server was only getting ready.
    if (came || this.came.length) this.came = [...this.came, came].slice(-8);
    if (!waiting) this.settling = 0;
    if (!waiting || now <= this.settling) return undefined;
    // Nothing at all isn't slow: the connection is gone, and what comes after that is a start of its own.
    if (!came && !this.came.at(-2)) return void this.jumped();
    this.dry = [...this.dry.filter((s) => now - s < DRY.within), now];
    const speed = least ? Math.max(...this.came) : this.came.reduce((a, b) => a + b, 0) / this.came.length;
    const slow = this.came.length >= SURE && speed < takes * 0.95;
    if (!speed || (!slow && this.dry.length < DRY.most)) return undefined;
    this.jumped();
    return speed;
  }
}

// ---------- For the players ----------

/** A connection that didn't keep up counts as that slow for so long, for the videos after this one too. Then it's tried anew. */
const PACE_MS = 30 * 60_000;

/** What a player saw of a video since it last looked, about a second ago. */
export interface Look {
  /** The seconds since then. */
  passed: number;
  /** The seconds of the video that it has played meanwhile, how fast it's meant to play, and how many more are loaded. */
  played: number;
  rate: number;
  ahead: number;
  /** Whether it had to wait for more of the video in that time, as the player says. */
  waited: boolean;
  /** The bits a second that came in. */
  came: number;
  /** The connection carries more than that: the time between two pieces of the video was counted as well. */
  least?: boolean;
}

/** After so many seconds without a look (the computer slept, say) nobody knows what happened in between. */
const BLIND = 3;
/** Two looks closer together than this come from a player that was busy: the second one isn't another second. */
const BUSY = 0.5;
/**
 * With enough loaded for so many seconds, it's something else than the connection that it waits for: a browser says so
 * too when the computer is slow with the picture. After a wait the players go on with less than that.
 */
const LOADED = 3;

/** What a player keeps about quality while it's there: what's chosen, and how its connection does. */
export class QualityKeeper {
  /** Picked in the player. It stays for the episodes that follow, until the player is closed. */
  picked?: Quality;
  private keeping = new KeepingUp();
  /** How fast a server's connection was when it didn't keep up. */
  private pace?: { server: string; speed: number; at: number };

  /** `standing`: the choice in Settings. */
  constructor(private standing: () => Quality | undefined) {}

  get chosen(): Quality {
    return this.picked ?? this.standing() ?? 'auto';
  }

  /** What the server has to keep to for a video, by what's chosen: undefined when its file takes no more than that. */
  limitFor(server: string, source: any): Limit | undefined {
    const known = this.pace?.server === server && Date.now() - this.pace.at < PACE_MS;
    const limit = this.chosen === 'auto' ? startsWith(source, known ? this.pace!.speed : undefined) : limitOf(this.chosen);
    return limit && (bitrateOf(source) ?? Infinity) > limit.bitrate ? limit : undefined;
  }

  /** A better one than `now` for a converted video that has to be loaded from another place anyway: `limit` undefined is its file. */
  better(server: string, source: any, now: Limit): { limit: Limit | undefined } | undefined {
    const limit = this.limitFor(server, source);
    return !limit || limit.bitrate > now.bitrate ? { limit } : undefined;
  }

  /** For the controls. `limit`: what the server keeps to now. Undefined when there's nothing smaller to choose. */
  state(source: any, limit: Limit | undefined): QualityState | undefined {
    const limits = limitsFor(source);
    if (!limits.length) return undefined;
    const q = this.chosen;
    // A choice this file takes less than, or that can't be had, comes to the same as its file.
    return { chosen: q === 'auto' || (typeof q === 'number' && limit) ? q : 'original', now: limit, limits, file: fileName(source) };
  }

  /** Another stream is open. */
  opened() {
    this.keeping = new KeepingUp();
  }

  /** It's in another place now: what it waits for there says nothing about the connection yet. */
  moved() {
    this.keeping.jumped();
  }

  /** How fast a converted video comes, once the connection is known to be slow. `least`: it carries at least so much. */
  brings(speed: number, least = false) {
    if (this.pace) this.pace = { ...this.pace, speed: least ? Math.max(this.pace.speed, speed) : speed, at: Date.now() };
  }

  /**
   * Another second of a video that plays (see KeepingUp). The answer is what it has to come down to, when that's left
   * to Marquee and the connection doesn't keep up.
   */
  second(server: string, source: any, limit: Limit | undefined, { passed, played, rate, ahead, waited, came, least }: Look): Limit | undefined {
    const bits = limit?.bitrate ?? bitrateOf(source);
    if (this.chosen !== 'auto' || !bits || passed > BLIND || passed < BUSY) return undefined;
    const waiting = waited && played < (passed * rate) / 2 && ahead < LOADED * rate;
    const speed = this.keeping.tick(waiting, came, bits * rate, least);
    const to = speed && lower(limitsFor(source), bits, speed);
    if (!speed || !to) return undefined;
    this.pace = { server, speed, at: Date.now() };
    return to;
  }
}
