// Plays a film whose sound a browser can't decode, Dolby and DTS mostly, without having the server convert it: the picture
// goes to the browser's player as it is in the file, and beside it the sound, decoded here and packed again without a loss
// (Media Source Extensions). A worker reads the file and does the work, this feeds what comes of it to the <video>.
import wasmUrl from './sound.wasm?url';
import OwnWorker from './worker?worker';
import { CODECS } from './frames';
import type { Answer, Ask } from './worker';

const FLAC = 'audio/mp4; codecs="flac"';
/** What has to be there before it begins, and the most that's asked for at a time after that. */
const FIRST_S = 0.4;
const PART_S = 2;
/** So much is kept ahead, or as much as the browser has room for. */
const AHEAD_S = 30;
/** The waits before the file is asked for again when it didn't come. The last goes for all that follow. */
const AGAIN_MS = [500, 1000, 2000, 4000];
/** A moment this close before what's there is in it. */
const NEAR_S = 0.1;
/** Key frames aren't further apart than this. The player begins at the one before the moment it was asked for. */
const BEFORE_S = 12;

/** Whether the browser takes a picture beside FLAC. The film's own codec is asked for once it's open. */
const TAKES = typeof MediaSource !== 'undefined' && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && MediaSource.isTypeSupported(FLAC);
const PICTURES = new Set(['h264', 'hevc', 'av1']);
const FILES = /\b(mkv|matroska|mp4|m4v|mov)\b/;

/** The kinds of sound that can be had this way (as the server calls them), for what it's told of this player. */
export const ownCodecs: string[] = TAKES ? CODECS : [];

/** Whether it goes for this file and one of its sound tracks. */
export function ownsSound(source: any, track: any): boolean {
  const picture = (source?.MediaStreams || []).find((x: any) => x.Type === 'Video')?.Codec;
  return ownCodecs.includes(String(track?.Codec).toLowerCase()) && PICTURES.has(String(picture).toLowerCase()) && FILES.test(String(source?.Container).toLowerCase());
}

interface Film {
  url: string;
  /** Which of its sound tracks, from 0, and what that is. */
  sound: number;
  codec: string;
  /** How long it is, and where it begins, in seconds: with the key frame before that, if it's no further back than `near`. */
  length: number;
  at: number;
  near: number;
}

export class OwnSound {
  /** Where it began, in seconds, once that's known. */
  began?: number;
  private worker = new OwnWorker();
  private media = new MediaSource();
  private address = URL.createObjectURL(this.media);
  private picture?: SourceBuffer;
  private sound?: SourceBuffer;
  /** What's to be handed to each, in order. `stays`: whatever else is wanted meanwhile, nothing goes without it. */
  private queue: { to: 'picture' | 'sound'; data: Uint8Array; stays?: boolean }[] = [];
  /** Counts the places it was told to go on from: what was asked for before the last one isn't wanted. */
  private turn = 0;
  private asking = true;
  /** How far the worker has come. */
  private until: number;
  private over = false;
  /** Where the film ends, once that's known. */
  private last?: number;
  /** Where it was told to go last, until that's there. */
  private going?: number;
  /** What the picture is, for the browser. */
  private type?: string;
  private ahead = AHEAD_S;
  private tries = 0;
  private again?: number;
  private closed = false;

  /** `wrong`: it can't be played this way, or not any more. */
  constructor(
    private video: HTMLVideoElement,
    private film: Film,
    private wrong: (why: Error) => void,
  ) {
    this.until = this.going = film.at;
    this.worker.onmessage = ({ data }: MessageEvent<Answer>) => this.told(data);
    this.worker.onerror = (e) => this.stop(e.message);
    this.media.addEventListener('sourceopen', () => this.feed(), { once: true });
    for (const ev of ['seeking', 'timeupdate', 'waiting']) video.addEventListener(ev, this.feed);
    this.open();
    video.src = this.address;
    video.currentTime = film.at;
  }

  private ask(a: Ask) {
    this.asking = true;
    this.worker.postMessage(a);
  }

  private open() {
    const { url, sound, codec, at, near } = this.film;
    this.ask({ type: 'open', url, wasm: new URL(wasmUrl, location.href).href, sound, codec, at, near, seconds: FIRST_S });
  }

  private told(a: Answer) {
    if (this.closed) return;
    if (a.type === 'next' && a.start) this.queue.push({ to: 'sound', data: a.start, stays: true });
    if (a.type !== 'open' && a.turn !== this.turn) return this.feed();
    if (a.type === 'open') {
      if (!MediaSource.isTypeSupported(a.picture)) return this.stop(`${a.picture} isn’t played here`);
      this.type = a.picture;
      // A hair later, or rounding makes it the one before. (It may have been moved meanwhile.)
      if (a.from < this.film.at) {
        const from = a.from + 0.001;
        if (this.going === this.film.at) this.until = this.going = from;
        if (this.video.currentTime === this.film.at) this.video.currentTime = from;
        this.began = from;
      }
      this.queue.push({ to: 'picture', data: a.start, stays: true });
    } else if (a.type === 'next') {
      this.asking = false;
      this.tries = 0;
      this.until = a.until;
      this.over = a.over;
      if (a.over) this.last = a.until;
      if (a.picture) this.queue.push({ to: 'picture', data: a.picture });
      if (a.sound) this.queue.push({ to: 'sound', data: a.sound });
    } else if (!a.lost) return this.stop(a.why);
    else {
      const wait = AGAIN_MS[Math.min(this.tries++, AGAIN_MS.length - 1)];
      this.again = window.setTimeout(() => (this.type ? this.goOn(this.until) : this.open()), wait);
      return;
    }
    this.feed();
  }

  /** Hands on what there is, and asks for more while there's less than enough ahead. */
  private feed = () => {
    const { media, video } = this;
    if (this.closed || media.readyState === 'closed' || !this.type) return;
    if (!this.picture) {
      try {
        // Both have to be there before either gets anything.
        this.picture = media.addSourceBuffer(this.type);
        this.sound = media.addSourceBuffer(FLAC);
        if (this.film.length > 0) media.duration = this.film.length;
      } catch (e) {
        return this.stop(String(e));
      }
      for (const b of [this.picture, this.sound]) {
        b.addEventListener('updateend', this.feed);
        b.addEventListener('error', () => this.stop('The browser can’t take what was made of this film'));
      }
    }
    const [picture, sound] = [this.picture, this.sound!];

    const now = video.currentTime;
    if (!this.follows(now)) return;

    for (const next of [this.queue.find((x) => x.to === 'picture'), this.queue.find((x) => x.to === 'sound')]) {
      const to = next?.to === 'picture' ? picture : sound;
      if (!next || to.updating) continue;
      try {
        to.appendBuffer(next.data as BufferSource);
        this.queue = this.queue.filter((x) => x !== next);
      } catch (e) {
        if ((e as DOMException).name !== 'QuotaExceededError') return this.stop(String(e));
        // No room: from now on less is kept ahead. What has played makes room by itself, and if not, what's far enough
        // behind goes (as far as the next key frame, which mustn't be after what's playing).
        this.ahead = Math.max(PART_S * 2, Math.min(this.ahead, this.until - now - PART_S));
        const played = now - BEFORE_S;
        if (played > 0 && to.buffered.length && to.buffered.start(0) < played) to.remove(0, played);
      }
    }
    if (this.queue.length || picture.updating || sound.updating) return;
    if (this.over) {
      if (media.readyState === 'open') media.endOfStream();
    } else if (!this.asking && this.until - now < this.ahead) {
      // With little left a large part would come too late.
      const seconds = Math.min(PART_S, Math.max(FIRST_S, this.until - now));
      this.ask({ type: 'next', turn: this.turn, seconds });
    }
  };

  /** Whether what comes next is what's needed. Otherwise the worker goes to where it is. */
  private follows(now: number): boolean {
    if (!this.video.readyState) return true;
    const { buffered } = this.video;
    let end: number | undefined;
    for (let i = 0; i < buffered.length; i++) if (buffered.start(i) <= now + NEAR_S && buffered.end(i) > now) end = buffered.end(i);
    const coming = this.asking || !!this.queue.length || this.picture!.updating || this.sound!.updating;
    if (end == null) {
      // It's on its way there, from the key frame before it.
      if (this.going != null && (this.going === now || (coming && now < this.going && this.going - now < BEFORE_S))) return true;
      return this.goOn(now), false;
    }
    // The film's last part is there already.
    if (this.last && end > this.last - NEAR_S) return (this.over = true);
    // The worker is somewhere else, because of a place that was left again, and there's a gap after this or all the rest.
    if (coming || Math.abs(this.until - end) < PART_S || end === this.going || end - now > this.ahead) return true;
    return this.goOn(end), false;
  }

  /** The worker reads on from another place. */
  private goOn(at: number) {
    window.clearTimeout(this.again);
    this.going = this.until = at;
    this.queue = this.queue.filter((x) => x.stays);
    this.over = false;
    this.ask({ type: 'next', turn: ++this.turn, at, seconds: FIRST_S });
  }

  private stop(why: string) {
    if (this.closed) return;
    this.destroy();
    this.wrong(new Error(why));
  }

  destroy() {
    this.closed = true;
    window.clearTimeout(this.again);
    this.worker.terminate();
    for (const ev of ['seeking', 'timeupdate', 'waiting']) this.video.removeEventListener(ev, this.feed);
    URL.revokeObjectURL(this.address);
  }
}
