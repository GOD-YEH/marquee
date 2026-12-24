// Pictures of a video's moments for the timeline, made here out of its own file, for videos the server has made none of.
// The index in the file says where its key frames are (keyframes.ts). One is fetched and decoded at a time, so a picture
// costs the server about as much as a moment of playing.
import { keyFrames, type KeyFrames } from '../keyframes';

/** The most room a picture has over the timeline, in CSS pixels. An upright video's is narrower. */
const ROOM = { width: 200, height: 150 };
/** How large a picture of these proportions is there. */
export function roomFor({ width, height }: { width: number; height: number }) {
  const scale = Math.min(ROOM.width / width, ROOM.height / height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** So many are kept for when the pointer comes back: about 20 MB. */
const KEPT = 60;
/** Some computers have few decoders to give away, so it's let go when nobody has pointed at the timeline for so long. */
const IDLE_MS = 10_000;
/** An answer has to come within this, and a server that gave none is asked again after that. */
const ANSWER_MS = 15_000;
const AGAIN_MS = 5_000;
/** After so many pictures in a row that came to nothing, there are none. */
const FAILURES = 3;

export class Stills {
  /** Its pictures' proportions, once it's known that there will be some. */
  shape?: KeyFrames['shape'];
  /** There won't be any: this file, this browser or this server can't. */
  none = false;
  private film?: KeyFrames;
  private camera?: Camera;
  private kept = new Map<number, ImageBitmap>();
  private last?: ImageBitmap;
  private wanted?: number;
  private busy = false;
  private over = false;
  private failures = 0;
  private notBefore = 0;
  private request?: AbortController;
  private idle?: number;

  /** `changed`: there's something new to show. */
  constructor(
    private url: string,
    private changed: () => void,
  ) {}

  /** A moment's picture or, until it's there, the one shown before. */
  at(t: number): ImageBitmap | undefined {
    return (this.film && this.kept.get(lastBefore(this.film.times, t))) ?? this.last;
  }

  /** Has a moment's picture made. Only the last one asked for is; without a moment it's got ready for one. */
  want(t?: number) {
    this.wanted = t ?? this.wanted;
    if (!this.busy && !this.over && performance.now() >= this.notBefore) void this.work();
  }

  close() {
    this.over = true;
    this.request?.abort();
    this.rest();
    this.kept.forEach((x) => x.close());
    this.kept.clear();
    this.last = undefined;
  }

  private async work() {
    this.busy = true;
    try {
      if (!this.film) {
        const film = await keyFrames(this.read);
        if (this.over) return;
        if (!film || !(await canTake(film))) return this.giveUp();
        this.film = film;
        this.shape = film.shape;
        this.changed();
      }
      while (this.wanted != null && !this.over) {
        const n = lastBefore(this.film.times, this.wanted);
        this.wanted = undefined;
        const picture = this.kept.get(n) ?? (await this.make(this.film, n));
        if (this.over) return picture?.close();
        if (!picture) {
          if (++this.failures >= FAILURES) this.giveUp();
          continue;
        }
        this.failures = 0;
        // The ones looked at longest ago are first in line to go.
        this.kept.delete(n);
        this.kept.set(n, (this.last = picture));
        const [oldest, old] = this.kept.entries().next().value!;
        if (this.kept.size > KEPT) (this.kept.delete(oldest), old.close());
        this.changed();
      }
    } catch (e) {
      if (e instanceof NoPieces) this.giveUp();
      else this.notBefore = performance.now() + AGAIN_MS;
    } finally {
      this.busy = false;
    }
  }

  private giveUp() {
    if (this.over) return;
    this.close();
    this.none = true;
    this.changed();
  }

  private async make(film: KeyFrames, n: number) {
    clearTimeout(this.idle);
    this.camera ??= typeof VideoDecoder === 'undefined' ? secondVideo(this.url, film) : decoder(film);
    const shot = await this.camera.take(n);
    this.idle = window.setTimeout(() => this.rest(), IDLE_MS);
    if (!shot) return undefined;
    // It's as large as it's shown, on a sharp screen twice that: a kept 4K picture would take 30 MB.
    this.shape = { width: shot.width, height: shot.height };
    const { width, height } = roomFor(shot);
    const scale = Math.min(2, Math.ceil(devicePixelRatio));
    const canvas = new OffscreenCanvas(width * scale, height * scale);
    const g = canvas.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(shot.image, 0, 0, canvas.width, canvas.height);
    shot.done();
    return canvas.transferToImageBitmap();
  }

  private rest() {
    clearTimeout(this.idle);
    this.camera?.close();
    this.camera = undefined;
  }

  private read = async (from: number, to: number) => {
    const request = (this.request = new AbortController());
    const timer = setTimeout(() => request.abort(), ANSWER_MS);
    try {
      const r = await fetch(this.url, { headers: { Range: `bytes=${from}-${to - 1}` }, cache: 'no-store', signal: request.signal });
      if (r.status === 206) return new Uint8Array(await r.arrayBuffer());
      if (r.status === 416) return new Uint8Array(); // the file ends before this
      request.abort(); // it may be sending the whole file
      if (r.status >= 500) throw new Error(`The server answered ${r.status}`);
      throw new NoPieces();
    } finally {
      clearTimeout(timer);
    }
  };
}

/** The server doesn't give parts of this file. */
class NoPieces extends Error {}

/** Which key frame a moment is shown by: the last one up to it, as it's mostly of the same shot. */
export function lastBefore(times: number[], t: number) {
  let [from, to] = [0, times.length];
  while (to - from > 1) {
    const middle = (from + to) >> 1;
    if (times[middle]! <= t) from = middle;
    else to = middle;
  }
  return from;
}

// ---------------------------------------------------------------- what turns a key frame into a picture

interface Camera {
  /** Undefined when nothing came of it. Throws when the server can't be reached. */
  take(n: number): Promise<{ image: CanvasImageSource; width: number; height: number; done(): void } | undefined>;
  close(): void;
}

async function canTake(film: KeyFrames) {
  if (typeof VideoDecoder === 'undefined') return true; // it'll show
  return VideoDecoder.isConfigSupported(film.config).then(
    (r) => !!r.supported,
    () => false,
  );
}

function decoder(film: KeyFrames): Camera {
  let is: VideoDecoder | undefined;
  let got: VideoFrame | undefined;
  const close = () => {
    if (is && is.state !== 'closed') is.close();
    got?.close();
    is = got = undefined;
  };
  return {
    async take(n) {
      const data = await film.frame(n);
      if (!data) return undefined;
      try {
        if (is?.state !== 'configured') {
          is = new VideoDecoder({ output: (frame) => (got?.close(), (got = frame)), error: () => undefined });
          is.configure(film.config);
        }
        is.decode(new EncodedVideoChunk({ type: 'key', timestamp: 0, data }));
        await is.flush();
      } catch {
        close(); // it's of no use after a failure
      }
      const image = got;
      got = undefined;
      return image && { image, width: image.displayWidth, height: image.displayHeight, done: () => image.close() };
    },
    close,
  };
}

/** A page that isn't served over https gets no decoder. There a second video does it, set to the key frame. */
function secondVideo(url: string, film: KeyFrames): Camera {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'metadata';
  video.src = url;
  const event = (name: string) =>
    new Promise<void>((done, failed) => {
      video.addEventListener(name, () => done(), { once: true });
      video.addEventListener('error', failed, { once: true });
      setTimeout(failed, ANSWER_MS);
    });
  return {
    async take(n) {
      try {
        if (!video.readyState) await event('loadedmetadata');
        video.currentTime = film.times[n]! + 0.001;
        await event('seeked');
      } catch {
        return undefined;
      }
      return { image: video, width: video.videoWidth, height: video.videoHeight, done: () => undefined };
    },
    close() {
      video.removeAttribute('src');
      video.load();
    },
  };
}
