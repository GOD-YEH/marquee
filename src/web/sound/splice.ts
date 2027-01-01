// Puts a film's picture, as it is, and its sound, decoded here, back together for the browser's own player.
import { fragment, pictureStart, soundStart, TICKS, type Sample } from './boxes';
import type { Decoder } from './decoder';
import type { Frames, Piece, Pieces } from './frames';
import type { Read } from '../../film';

/** What comes next of a film. */
export interface Part {
  picture?: Uint8Array;
  sound?: Uint8Array;
  /** Both are there up to here, in seconds. */
  until: number;
  /** It was the last. */
  over: boolean;
}

/** The most frames that are decoded before one that's shown earlier, when a film doesn't keep to what it says. */
const REORDERED = 16;
/** Times in a file are rounded. A piece of sound this far from its place isn't: something is missing, or too much. */
const OFF_S = 0.05;
/** So far behind the picture there's no sound any more. */
const SILENT_S = 5;

export class Splice {
  private pieces!: Pieces;
  private number = 0;
  /** Frames in the order they're decoded in, and the times of all that haven't been given out, in the order they're shown in. */
  private frames: { data: Uint8Array; time: number; key: boolean }[] = [];
  private times: number[] = [];
  /** The next frame's turn, in ticks, and the next block's first sample, counted from the start of the film. */
  private turn = 0;
  private heard = 0;
  private begun = false;
  private late: number;

  constructor(
    private film: Frames,
    private decoder: Decoder,
    private read: Read,
  ) {
    this.late = film.picture.late;
  }

  /** The next part begins with the key frame before this. */
  from(at: number, read = this.read) {
    this.read = read;
    this.pieces = this.film.from(at, read);
    this.decoder.reset();
    this.frames = [];
    this.times = [];
    this.begun = false;
    this.turn = Math.round(this.pieces.start * TICKS);
    if (this.decoder.rate) this.heard = Math.round(this.pieces.start * this.decoder.rate);
  }

  /** When the picture it began with is shown. */
  get start() {
    return this.pieces.start;
  }
  get pictureStart() {
    return pictureStart(this.film.picture);
  }
  /** Known with the first part that has any sound. */
  get soundStart() {
    const { rate, channels, bits, setup } = this.decoder;
    return soundStart(rate, channels, bits, setup);
  }
  get pictureType() {
    return `video/mp4; codecs="${this.film.picture.codec}"`;
  }

  /** So many seconds more, of both. */
  async next(seconds: number): Promise<Part> {
    const [pictures, sounds]: [Sample[], Sample[]] = [[], []];
    const enough = this.reached() + seconds;
    let first = this.turn;
    let over = false;
    while (this.reached() < enough && !over) {
      const some = await this.pieces.next();
      over = !some;
      for (const p of some ?? []) p.sound ? this.hear(p) : this.see(p);
      if (!pictures.length) first = this.times[0] ?? first;
      this.show(pictures, over);
      if (!this.decoder.rate && this.turn / TICKS > this.pieces.start + SILENT_S) throw new Error('Nothing is heard');
      this.fillIn(over);
      for (let b; (b = this.decoder.rate ? this.decoder.block(over) : undefined); ) {
        sounds.push({ data: b.data, lasts: b.samples, key: true, later: 0 });
        this.heard += b.samples;
      }
    }
    const part: Part = { until: this.reached(), over };
    if (pictures.length) part.picture = fragment(++this.number, first, pictures);
    if (sounds.length) part.sound = fragment(++this.number, sounds.reduce((at, s) => at - s.lasts, this.heard), sounds);
    return part;
  }

  /** Up to where both have been given out, in seconds. */
  private reached() {
    const { rate } = this.decoder;
    return Math.min(this.turn / TICKS, rate ? this.heard / rate : this.pieces.start);
  }

  // ---------- The picture ----------

  private see({ time, data, key }: Piece) {
    const t = Math.round(time! * TICKS);
    // Frames that are shown before the one it begins with need some that aren't here.
    if (!this.begun && this.frames.length && t < this.frames[0]!.time) return;
    if (this.frames.length && t > this.frames[0]!.time) this.begun = true;
    // Its turn has gone by already.
    if (t < this.turn) this.late = REORDERED;
    this.frames.push({ data, time: t, key });
    let i = this.times.length;
    while (i && this.times[i - 1]! > t) i--;
    this.times.splice(i, 0, t);
  }

  /**
   * Each frame's turn to be decoded is the time that comes next of those they're shown at. That's known once so many have
   * come after it that none of them can be shown before.
   */
  private show(into: Sample[], over: boolean) {
    while (this.frames.length > (over ? 0 : this.late + 1)) {
      const { data, time, key } = this.frames.shift()!;
      const turn = this.times.shift()!;
      // Nobody knows how long the last one is shown: as long as the one before.
      const next = this.times[0] ?? turn + (into.at(-1)?.lasts || TICKS / 24);
      into.push({ data, key, lasts: Math.max(1, next - turn), later: time - turn });
      this.turn = Math.max(turn + 1, next);
    }
  }

  // ---------- The sound ----------

  private hear({ time, data }: Piece) {
    const { decoder } = this;
    const known = decoder.rate;
    const waiting = decoder.waiting;
    const more = decoder.decode(data);
    if (!more) return;
    if (!known) this.heard = Math.round(this.pieces.start * decoder.rate);
    if (time == null) return;
    // How much later it is than what's there says.
    const off = Math.round(time * decoder.rate) - this.heard - waiting;
    const begins = !waiting && this.heard === Math.round(this.pieces.start * decoder.rate);
    if (Math.abs(off) <= (begins ? 0 : OFF_S * decoder.rate)) return;
    if (off > 0) decoder.silence(off, more);
    else if (begins && more + off > 0) decoder.drop(-off);
    else decoder.undo(more);
  }

  /** The sound may end before the picture, or stop for a while. */
  private fillIn(over: boolean) {
    const { decoder } = this;
    if (over || !decoder.rate) return;
    const missing = Math.round((this.turn / TICKS) * decoder.rate) - this.heard - decoder.waiting;
    if (missing > SILENT_S * decoder.rate) decoder.silence(missing);
  }
}
