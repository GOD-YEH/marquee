// The Mac app plays video in a browser's player, which keeps some ten seconds of a film ahead: a
// connection that's gone for longer stops the picture. So the app reads the file ahead itself, up to
// five minutes of it, into memory, and the player gets it from there (marquee-media://stream/…, see
// main.ts). On Windows mpv does this by itself.
//
// It comes by one request, from where the player is on. When enough of it is here the request ends,
// because a server drops a connection that nobody reads from, and the next is made once a quarter of
// it has been played. A jump to something that's here needs none. A request that's lost is made
// again, and the player only notices when nothing is left to play.
//
// The fonts attached to a film lie before the video, tens of megabytes of them in some, and a player reads all that
// before it shows a picture, though it has no use for them: the page gets them for itself (web/subtitles.ts). So their
// part of the file is never fetched, and the player is told that it's empty.
import os from 'node:os';
import { attachedIn, emptied, type Part } from '../src/film';
import { firstOf } from '../src/keyframes';
import { stampOf } from './fileFetch';
import type { Kept } from './types';

const MB = 1024 * 1024;
const BLOCK = MB;
/** How much is kept ahead: so many seconds at the file's own rate, but no more than this. A Mac with little memory spares less. */
const AHEAD_S = 300;
const AHEAD_MOST = Math.min(512 * MB, os.totalmem() / 32);
/** And of what has been played, for a jump back. */
const BEHIND_S = 60;
const BEHIND_MOST = 96 * MB;
const LEAST = 16 * MB;
/** So much of a film that isn't playing yet, from where it's going to begin. It's let go when nobody plays it. */
const SOON_S = 5;
const SOON_LEAST = 4 * MB;
const SOON_MOST = 24 * MB;
const SOON_MS = 120_000;
/** With less than this part of it left, more is fetched. */
const LOW = 0.75;
/** A request that will have come this far soon isn't replaced by one from there. */
const NEAR = 4 * MB;
/**
 * A film whose picture and sound are far apart in the file is read in two places, by turns. Each has its share of
 * the memory, a place for so long after it was read last. A turn brings this much, unless something else is waited for.
 */
const TURN = 8 * MB;
const PLACE_MS = 30_000;
/**
 * Two requests that wait take turns as well, of this much. If they changed places with every piece that comes, nearly all
 * the time would go into asking: each change takes as long as the server needs to answer.
 */
const SHARE = MB;
/** The start and the end of a file stay: its index is there, and opening it again begins with that. */
const INDEX = 4 * MB;
/** What the player gets at a time. */
const PIECE = 256 * 1024;
/** Fonts that take less than this come along: another request would take as long. */
const FEW = 512 * 1024;
/** A server may have to wake a disk before it answers. After that a silence means that the connection is gone. */
const ANSWER_MS = 30_000;
const SILENT_MS = 8_000;
/** The waits before a request that brought nothing is made again. The last goes for all that follow. */
const AGAIN_MS = [500, 1_000, 2_000, 4_000];

export type Ask = (url: string, range: string, signal: AbortSignal) => Promise<Response>;

/** A piece of the file, filled from one place on. */
interface Block {
  data: Uint8Array<ArrayBuffer>;
  from: number;
  to: number;
}
/** One of the player's requests, and a place in the file for a while after. */
interface Reader {
  at: number;
  to: number;
  /** When it last took something. */
  last: number;
  over?: boolean;
  /** It only has the film made ready: what the player waits for comes first. */
  early: boolean;
  /** It waits: nothing is here for it. */
  wake?: () => void;
}
/** The request to the server, and which of the player's it was made for. */
interface Coming {
  at: number;
  got: number;
  stop: AbortController;
  for?: Reader;
}

export class ReadAhead {
  private film?: Film;
  /** The start of one that's likely to be played next. */
  private soon?: Film;
  private forget?: NodeJS.Timeout;

  /** `most`: the memory it may take, in bytes. */
  constructor(
    private ask: Ask,
    private most = AHEAD_MOST,
  ) {}

  /**
   * Answers the player's request for a file. `bits`: how many of them a second of it takes, 0 when nobody knows.
   * `soon`: it isn't playing yet. Only what's asked for is fetched then, and a little of what follows.
   */
  serve(url: string, bits: number, range: string | null, soon = false): Promise<Response> {
    const from = Number(/^bytes=(\d+)-/.exec(range ?? '')?.[1] ?? 0);
    const key = fileIn(url);
    const second = bits / 8 || MB;
    if (soon && this.film?.key !== key) return this.begin(key, url, second).serve(range, soon);
    // One that can't be had any more may be back when it's opened again.
    if (this.film?.key !== key || (this.film.refused && from === 0)) {
      const begun = this.soon?.key === key && !this.soon.refused ? this.soon : undefined;
      if (begun) this.soon = undefined;
      this.close();
      this.film = begun ?? new Film(key, url, this.ask);
      this.film.room(between(LEAST, second * AHEAD_S, this.most), between(LEAST, second * BEHIND_S, Math.min(BEHIND_MOST, this.most)));
    }
    this.film.url = url;
    return this.film.serve(range, soon);
  }

  private begin(key: string, url: string, second: number): Film {
    if (this.soon?.key !== key || this.soon.refused) {
      this.soon?.close();
      this.soon = new Film(key, url, this.ask);
      this.soon.room(between(SOON_LEAST, second * SOON_S, SOON_MOST) + firstOf(second), MB);
    }
    clearTimeout(this.forget);
    this.forget = setTimeout(() => this.drop(), SOON_MS);
    this.forget.unref();
    return this.soon;
  }

  private drop() {
    clearTimeout(this.forget);
    this.soon?.close();
    this.soon = undefined;
  }

  /** What's ready of the file after what the player has. */
  get kept(): Kept {
    return { bytes: this.film?.ahead ?? 0, over: !!this.film?.refused };
  }

  /** The player is closed: nothing more is fetched, and the memory is free again. */
  close() {
    this.drop();
    this.film?.close();
    this.film = undefined;
  }
}

const between = (least: number, n: number, most: number) => Math.min(Math.max(least, n), most);

/** Which file it is. The rest of the address says who is watching it. */
function fileIn(url: string) {
  const { origin, pathname, searchParams } = new URL(url);
  return `${origin}${pathname} ${searchParams.get('mediaSourceId')}`;
}

class Film {
  /** Why there's no more of it to be had: the server's answer. */
  refused?: number;
  private size = 0;
  private type = '';
  private stamp?: string;
  private opening?: Promise<unknown>;
  private blocks = new Map<number, Block>();
  /** The one that took something last comes first. */
  private readers: Reader[] = [];
  private coming?: Coming;
  private tries = 0;
  private again?: NodeJS.Timeout;
  private closed = false;
  /** The fonts' part of it, and what the player gets as that part's head. */
  private left?: Part & { head: Uint8Array };
  /** They may be still to come, from this place on. It isn't given out before that's known. */
  private unsure?: number = 0;

  /** How much of it may be here: after the place the player is at, and before it. */
  private most = 0;
  private behind = 0;

  constructor(
    readonly key: string,
    public url: string,
    private ask: Ask,
  ) {}

  room(ahead: number, behind: number) {
    this.most = ahead;
    this.behind = behind;
  }

  get ahead() {
    const here = this.readers[0]?.at ?? 0;
    return this.length(here, this.until(here));
  }

  async serve(range: string | null, early = false): Promise<Response> {
    const [, start = '0', end = ''] = /^bytes=(\d+)-(\d*)$/.exec(range ?? '') ?? [];
    const from = Number(start);
    while (this.opening) await this.opening.catch(() => undefined);
    if (!this.size) {
      const opening = (this.opening = this.open(from));
      const asItIs = await opening.finally(() => (this.opening = undefined));
      if (asItIs) return asItIs;
    }
    if (this.refused || this.closed) return answer(null, this.refused ?? 410);
    const to = Math.min(this.size, end ? Number(end) + 1 : this.size);
    if (from >= to) return answer(null, 416, { 'Content-Range': `bytes */${this.size}` });

    const reader: Reader = { at: from, to, last: Date.now(), early };
    this.readers.unshift(reader);
    if (this.coming?.at === from) this.coming.for = reader;
    // The player asks anew: it may know that the connection is back.
    clearTimeout(this.again);
    this.again = undefined;
    this.fill();
    const body = new ReadableStream<Uint8Array>(
      {
        pull: async (to) => {
          const piece = await this.next(reader);
          if (piece) to.enqueue(piece);
          else to.close();
        },
        cancel: () => this.leave(reader),
      },
      { highWaterMark: 0 },
    );
    return answer(body, 206, { 'Content-Type': this.type, 'Accept-Ranges': 'bytes', 'Content-Length': `${to - from}`, 'Content-Range': `bytes ${from}-${to - 1}/${this.size}` });
  }

  close() {
    this.closed = true;
    this.halt();
    clearTimeout(this.again);
    // The memory is free at once this way. Left to be collected it can stay taken for hours, in a process with little to do.
    for (const { data } of this.blocks.values()) (data.buffer as ArrayBuffer & { transfer(size: number): ArrayBuffer }).transfer(0);
    this.blocks.clear();
    for (const r of this.readers) this.leave(r);
    this.readers = [];
  }

  /** The first request says how large the file is, and goes on as the one that fills the memory. One that can't be read in parts goes to the player as it is. */
  private async open(from: number): Promise<Response | undefined> {
    const stop = new AbortController();
    const res = await inTime(ANSWER_MS, stop, this.ask(this.url, `bytes=${from}-`, stop.signal));
    const part = partOf(res);
    if (part?.from !== from || !part.size || !res.body) {
      const told = ['content-type', 'content-length', 'content-range'].flatMap((h) => (res.headers.has(h) ? [[h, res.headers.get(h)!]] : []));
      return answer(res.body, res.status, Object.fromEntries(told));
    }
    this.size = part.size;
    this.type = res.headers.get('content-type') ?? 'video/mp4';
    this.stamp = stampOf(res);
    this.coming = { at: from, got: 0, stop };
    if (this.closed) this.halt();
    else void this.take(res, this.coming);
    return undefined;
  }

  // ---------- To the player ----------

  /** What comes next for one of its requests. Undefined at the end. */
  private async next(r: Reader): Promise<Uint8Array | undefined> {
    while (!r.over && r.at < r.to) {
      const piece = this.piece(r);
      if (piece) {
        r.at += piece.length;
        r.last = Date.now();
        if (this.readers[0] !== r) this.readers = [r, ...this.readers.filter((x) => x !== r)];
        this.fill();
        return piece;
      }
      // (With the rest refused it waits for good: an error would stop the player at once, with seconds left to play.)
      await new Promise<void>((wake) => {
        r.wake = wake;
        this.fill();
      });
      r.wake = undefined;
    }
    r.over = true;
    return undefined;
  }

  private leave(r: Reader) {
    r.over = true;
    r.wake?.();
  }

  /** Where the player reads, the last place first. What lies close to another is the same place. */
  private places(): number[] {
    const since = Date.now() - PLACE_MS;
    // The first stays in any case: the player lets go of its request now and then, and goes on from there later.
    this.readers = this.readers.filter((r, i) => !i || (r.at < r.to && (!r.over || r.last > since)));
    const places: number[] = [];
    for (const { at, last } of this.readers)
      if (!places.length || (last > since && places.every((p) => this.length(at, p) > this.behind || this.length(p, at) > this.most))) places.push(at);
    return places;
  }

  /** A copy, because the block may be used for another part of the file while this is on its way. */
  private piece({ at, to }: Reader): Uint8Array | undefined {
    const { left } = this;
    if (left && at >= left.from && at < left.to) {
      const empty = new Uint8Array(Math.min(PIECE, to - at, left.to - at));
      empty.set(left.head.subarray(at - left.from).subarray(0, empty.length));
      return empty;
    }
    const start = at % BLOCK;
    const b = this.blocks.get((at - start) / BLOCK);
    if (!b || start < b.from || start >= b.to) return undefined;
    // Not into the fonts, nor into what may be them.
    const stop = left && at < left.from ? left.from : at < BLOCK && !b.from ? (this.unsure ?? Infinity) : Infinity;
    const end = Math.min(b.to, start + PIECE, start + Math.min(to, stop) - at);
    return end > start ? b.data.slice(start, end) : undefined;
  }

  // ---------- From the server ----------

  /** Has the server send what's needed: what somebody waits for first of all, then what comes after the place the player is at. */
  private fill() {
    if (this.closed || this.refused || this.again) return;
    const c = this.coming;
    const places = this.places();
    const waits = this.readers.filter((r) => r.wake);
    const waiting = waits.find((r) => !r.early) ?? waits[0];
    if (waiting && c?.for && !this.hasHadItsTurn(c, c.for, waiting)) return;
    const from = waiting?.at ?? places[0] ?? 0;
    const next = this.until(from);
    const there = !!c && c.at <= next && next - c.at < NEAR;
    if (!waiting && c && !there && c.got < TURN) return;
    if (next >= this.size || (!waiting && this.length(from, next) >= (this.most / places.length) * (there ? 1 : LOW))) return this.halt();
    if (!there) void this.request(next, waiting);
  }

  /** Whether the one the server is sending to makes way for another that waits. */
  private hasHadItsTurn(c: Coming, now: Reader, next: Reader) {
    if (now === next || now.over || now.at >= now.to) return true;
    if (now.early !== next.early) return now.early || this.until(now.at) - now.at >= SHARE;
    return c.got >= SHARE;
  }

  private async request(at: number, by?: Reader) {
    this.halt();
    const c: Coming = (this.coming = { at, got: 0, stop: new AbortController(), for: by });
    let res: Response;
    try {
      res = await inTime(ANSWER_MS, c.stop, this.ask(this.url, `bytes=${at}-`, c.stop.signal));
      if (this.coming !== c) return void res.body?.cancel().catch(() => undefined);
      if (res.status >= 500 || res.status === 429 || res.status === 408) throw new Error(`The server answered ${res.status}`);
    } catch {
      return this.over(c);
    }
    const part = partOf(res);
    const same = part?.from === at && part.size === this.size && stampOf(res) === this.stamp;
    if (same && res.body) return this.take(res, c);
    // It's another file now, or there's none.
    this.halt();
    this.refused = res.status >= 400 && res.status !== 416 ? res.status : 410;
  }

  /** Keeps what a request brings, until it's told to stop or the connection is gone. */
  private async take(res: Response, c: Coming) {
    const body = res.body!.getReader();
    try {
      for (;;) {
        const { done, value } = await inTime(SILENT_MS, c.stop, body.read());
        if (this.coming !== c || done) break;
        const before = Math.floor(c.at / BLOCK);
        this.put(c.at, value);
        c.at += value.length;
        c.got += value.length;
        if (this.unsure != null) this.look();
        for (const r of this.readers) if (this.until(r.at) > r.at) r.wake?.();
        if (Math.floor(c.at / BLOCK) !== before) this.fill();
      }
    } catch {
      // over() tries again.
    }
    this.over(c);
  }

  /** Looks for the fonts in what has come. They're left out, and what follows them is asked for at once. */
  private look() {
    const b = this.blocks.get(0);
    if (!b || b.from) return;
    const found = attachedIn(b.data.subarray(0, b.to));
    this.unsure = typeof found === 'number' && b.to < Math.min(BLOCK, this.size) ? found : undefined;
    const here = this.until(0);
    if (typeof found !== 'object' || found.to > this.size || found.to - here < FEW) return;
    this.left = { ...found, head: emptied(found.to - found.from) };
    if (this.coming?.at !== here) return;
    this.halt();
    this.fill();
  }

  /** A request has ended. If that was too early it's made again: at once if it had brought something, otherwise after a while. */
  private over(c: Coming) {
    c.stop.abort();
    if (this.coming !== c) return;
    this.coming = undefined;
    if (c.got >= BLOCK || c.at >= this.size) {
      this.tries = 0;
      return this.fill();
    }
    const wait = AGAIN_MS[Math.min(this.tries++, AGAIN_MS.length - 1)];
    this.again = setTimeout(() => {
      this.again = undefined;
      this.fill();
    }, wait);
  }

  private halt() {
    const c = this.coming;
    this.coming = undefined;
    c?.stop.abort();
  }

  // ---------- In memory ----------

  /** How much of the file is between two places, not counting what's left out. */
  private length(from: number, to: number): number {
    const { left } = this;
    return to - from - (left ? Math.max(0, Math.min(to, left.to) - Math.max(from, left.from)) : 0);
  }

  /** How far the file is here without a gap, from a place on. */
  private until(from: number): number {
    const { left } = this;
    for (let at = from; ; ) {
      if (left && at >= left.from && at < left.to) at = left.to;
      const start = at % BLOCK;
      const b = this.blocks.get((at - start) / BLOCK);
      if (!b || start < b.from || start >= b.to) return at;
      at += b.to - start;
    }
  }

  private put(at: number, bytes: Uint8Array) {
    for (let i = 0; i < bytes.length; ) {
      const from = at % BLOCK;
      const n = (at - from) / BLOCK;
      const part = bytes.subarray(i, i + BLOCK - from);
      const to = from + part.length;
      let b = this.blocks.get(n);
      if (!b) this.blocks.set(n, (b = { data: this.makeRoom() ?? new Uint8Array(BLOCK), from, to }));
      b.data.set(part, from);
      // Two parts with a gap between them: the newer one stays.
      const joined = from <= b.to && to >= b.from;
      [b.from, b.to] = joined ? [Math.min(b.from, from), Math.max(b.to, to)] : [from, to];
      i += part.length;
      at += part.length;
    }
  }

  /**
   * Lets go of what's furthest from the places the player is at. What it has played goes before what it hasn't, and
   * each place's share of what comes next stays in any case: it would only be fetched again, without an end.
   */
  private makeRoom(): Block['data'] | undefined {
    let free: Block['data'] | undefined;
    const places = this.places();
    const share = this.most / places.length;
    const [before, after] = [(n: number, p: number) => this.length((n + 1) * BLOCK, p), (n: number, p: number) => this.length(p, n * BLOCK)];
    const away = (n: number) => Math.min(...places.map((p) => ((n + 1) * BLOCK <= p ? (before(n, p) * this.most) / this.behind : after(n, p))));
    const stays = (n: number) => n === 0 || (n + 1) * BLOCK > this.size - INDEX || places.some((p) => (n + 1) * BLOCK > p && after(n, p) <= share);
    while (this.blocks.size * BLOCK >= this.most + this.behind) {
      let [far, which] = [-1, -1];
      for (const n of this.blocks.keys()) if (!stays(n) && away(n) > far) [far, which] = [away(n), n];
      if (which < 0) break;
      free = this.blocks.get(which)!.data;
      this.blocks.delete(which);
    }
    return free;
  }
}

/** For the page, which is on another address. */
const answer = (body: ReadableStream | null, status: number, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { ...headers, 'Access-Control-Allow-Origin': '*' } });

/** Which part of a file an answer brings, and how large all of it is. */
function partOf(res: Response) {
  const m = res.status === 206 ? /^bytes (\d+)-\d+\/(\d+)$/.exec(res.headers.get('content-range') ?? '') : null;
  return m ? { from: Number(m[1]), size: Number(m[2]) } : undefined;
}

/** Stops a request that takes longer than this. */
async function inTime<T>(ms: number, stop: AbortController, what: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      stop.abort();
      reject(new Error('Nothing came'));
    }, ms);
  });
  try {
    return await Promise.race([what, late]);
  } finally {
    clearTimeout(timer);
  }
}
