// Fetches the smaller copy of a video that the server makes (electron/smaller.ts), by way of "<name>.part": piece by piece,
// as fast as they're made, into one file (electron/pieces.ts). One that was cut off goes on from the piece after the last
// one that's here, unless the server makes them differently by now: then it starts over. Where the server begins anew its
// pieces don't follow on from the ones before: what comes twice then is left out. The same rules as Android's
// core/PieceFetch.kt.
import fs from 'node:fs';
import path from 'node:path';
import { isBusy, LOOSE_BYTES, onDisk, patiently, sizeOf, type Fetched } from './fileFetch';
import { afterLast, clockOf, contentOf, endAt, indexOf, indexSize, readBegun, readHead, readList, recordOf, setTime, timesOf, type PerTrack, type Pieces, type Put, type Track } from './pieces';

/** A server needs its time for a piece, most of all for the first one: longer than this without a word means it's gone. */
const STALL_MS = 120_000;
/** A file can end a little before the library says it does. Then the server has nothing for its last seconds. */
const NEAR_THE_END_S = 20;
/** Pieces follow each other if there's no more than this between them. */
const APART_S = 0.5;
/** A server that begins anew does so at a whole picture, which is never further back than this. */
const BACK_S = 30;
/** What it has beyond its list is worth asking for when the film lacks this much at its end. */
const BEHIND_S = 0.2;
const MOST_MORE = 20;

/** Where the server offers the copy, and what it calls the work on it. */
export interface Copy {
  url: string;
  session?: string;
}

interface Options {
  /** Asks the server for the copy. Undefined when it doesn't make one. What goes wrong has the server's `status`. */
  ask: (signal: AbortSignal) => Promise<Copy | undefined>;
  /** The server can stop making it. */
  release: (copy: Copy) => void;
  headers: Record<string, string>;
  target: string;
  /** How much room there is for more, in bytes. */
  room: () => Promise<number>;
  /** How far it is, after each piece: how much is here, and how large the whole of it will be at this rate. */
  onBytes: (bytes: number, total: number) => void;
}

/** The server said no, or something went wrong there. */
class Refused extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

export class PieceFetch {
  private ctl = new AbortController();
  private cancelled = false;
  private moved = false;
  private part: string;

  constructor(private o: Options) {
    this.part = `${o.target}.part`;
  }

  /** What's here already stays for the next time. run() resolves once the file is let go of. */
  cancel() {
    this.cancelled = true;
    this.ctl.abort();
  }

  async run(): Promise<Fetched> {
    let copy: Copy | undefined;
    let out: fs.promises.FileHandle | undefined;
    try {
      await fs.promises.mkdir(path.dirname(this.o.target), { recursive: true });
    } catch (e) {
      return onDisk(e);
    }
    try {
      copy = await this.soon((signal) => this.o.ask(signal));
      if (!copy) return { kind: 'failed', why: 'copy' };
      const pieces = await this.list(copy.url);
      const head = pieces && (await this.get(pieces.head));
      if (!pieces || !head || !readHead(head)) return { kind: 'failed', why: 'copy' };
      try {
        await fs.promises.access(this.part).catch(() => fs.promises.writeFile(this.part, ''));
        out = await fs.promises.open(this.part, 'r+');
      } catch (e) {
        return onDisk(e);
      }
      return await this.fill(out, pieces, head);
    } catch (e: any) {
      if (this.cancelled) return { kind: 'cancelled' };
      const status = Number(e?.status) || 0;
      return status && !isBusy(status) ? { kind: 'failed', why: 'server', status } : { kind: 'dropped', moved: this.moved, status };
    } finally {
      await out?.close().catch(() => undefined);
      if (copy) this.o.release(copy);
    }
  }

  private async fill(out: fs.promises.FileHandle, { head: about, urls, seconds }: Pieces, head: Uint8Array): Promise<Fetched> {
    const { tracks, packed } = readHead(head)!;
    // What goes wrong with the file is the disk, not the server.
    const onto = async (data: Uint8Array, at: number) => {
      for (let n = 0; n < data.length; ) n += (await out.write(data, n, data.length - n, at + n)).bytesWritten;
    };
    const from = async (at: number, n: number) => {
      const data = new Uint8Array(n);
      return data.subarray(0, (await out.read(data, 0, n, at)).bytesRead);
    };
    let sizes: number[] = [];
    let end = head.length + indexSize(tracks.length, seconds.length);
    try {
      const had = await begun(out);
      const length = seconds.reduce((a, b) => a + b, 0);
      if (had && had.count === seconds.length && Math.abs(had.seconds - length) < 1 && readHead(had.head)?.packed === packed) {
        head = had.head;
        sizes = had.sizes;
      }
      end = head.length + indexSize(tracks.length, seconds.length) + sizes.reduce((a, b) => a + b, 0);
      await out.truncate(end);
      await onto(head, 0);
      await onto(recordOf(tracks, seconds, sizes), head.length);
    } catch (e) {
      return onDisk(e);
    }
    const length = seconds.reduce((a, b) => a + b, 0);
    let time = seconds.slice(0, sizes.length).reduce((a, b) => a + b, 0);
    let safe = end;
    // What the server's times are off by, and where the last piece ended.
    let by: PerTrack = new Map();
    let ended: Put['times'] | undefined;
    const follows = (content: Uint8Array) => {
      const now = timesOf(content);
      return !!ended && tracks.every(({ id, scale }) => Math.abs((now.get(id)?.from ?? 0) + (by.get(id) ?? 0) - (ended!.get(id)?.to ?? 0)) < APART_S * scale);
    };
    // A server that began sooner than it was asked to is that much behind, so it has more pieces than it said.
    let behind = 0;
    for (let i = sizes.length; i < urls.length || (behind > BEHIND_S && i < urls.length + MOST_MORE); i++) {
      const more = i >= urls.length;
      const url = more ? afterLast(urls[urls.length - 1], i - urls.length + 1, time) : urls[i];
      const content = url && (await this.piece(url, i > 0 && length - time < NEAR_THE_END_S));
      if (this.cancelled) return { kind: 'cancelled' };
      if (!content) break; // the film is over
      if (content.length > (await this.o.room())) return { kind: 'failed', why: 'space' };
      let again: PerTrack | undefined;
      if (i > 0 && !follows(content)) {
        again = clockOf(await this.get(about));
        if (this.cancelled) return { kind: 'cancelled' };
      }
      try {
        if (again) {
          by = beginsAt(content, tracks, clockOf(head), again, time);
          const begins = new Map([...timesOf(content)].map(([id, x]) => [id, x.from + by.get(id)!]));
          // The pieces that are here end where this one begins.
          for (let k = sizes.length, at = end; k-- > 0; ) {
            at -= sizes[k];
            const before = await from(at, sizes[k]);
            if ([...timesOf(before)].every(([id, x]) => x.to <= (begins.get(id) ?? Infinity)) && timesOf(before).size) break;
            endAt(before, begins);
            await onto(before, at);
          }
        }
        setTime(content, by);
        ended = timesOf(content);
        await onto(content, end);
        end += content.length;
        // Only what's here counts as here.
        if (end - safe >= LOOSE_BYTES) {
          await out.datasync();
          safe = end;
        }
        if (more) sizes[sizes.length - 1] += content.length;
        else sizes.push(content.length);
        await onto(recordOf(tracks, seconds, sizes), head.length);
      } catch (e) {
        return onDisk(e);
      }
      this.moved = true;
      time += seconds[i] ?? 0;
      behind = time - (ended.get(tracks[0].id)?.to ?? Infinity) / tracks[0].scale;
      this.o.onBytes(end, Math.round((end * length) / time));
    }
    try {
      const put: Put[] = [];
      for (let k = 0, at = end - sizes.reduce((a, b) => a + b, 0); k < sizes.length; at += sizes[k++]) put.push({ size: sizes[k], times: await timesIn(from, at, sizes[k]) });
      await onto(indexOf(tracks, seconds.length, put), head.length);
      // On the disk for good before it gets its name.
      await out.sync();
      await out.close();
      await patiently(() => fs.promises.rename(this.part, this.o.target));
      return { kind: 'done', size: await sizeOf(this.o.target) };
    } catch (e) {
      return onDisk(e);
    }
  }

  /** What a piece adds to the file. `last`: undefined when there's nothing there any more. */
  private async piece(url: string, last: boolean): Promise<Uint8Array | undefined> {
    try {
      const content = contentOf(await this.get(url));
      if (content.length) return content;
      throw new Refused(500); // it isn't a piece of video: something went wrong there
    } catch (e) {
      if (!(e instanceof Refused) || e.status === 401 || e.status === 403) throw e;
      if (last && (e.status === 404 || e.status === 500)) return undefined;
      // Whatever it says of one piece, it may have it later.
      throw isBusy(e.status) ? e : new Refused(500);
    }
  }

  private async list(url: string): Promise<Pieces | undefined> {
    for (let n = 0; n < 2; n++) {
      const list = readList(new TextDecoder().decode(await this.get(url)), url);
      if (!list || !('list' in list)) return list;
      url = list.list;
    }
    return undefined;
  }

  private get(url: string): Promise<Uint8Array> {
    return this.soon(async (signal, alive) => {
      const res = await fetch(url, { headers: this.o.headers, signal });
      if (!res.ok || !res.body) {
        await res.body?.cancel().catch(() => undefined);
        throw new Refused(res.status);
      }
      const parts: Uint8Array[] = [];
      for await (const x of res.body as unknown as AsyncIterable<Uint8Array>) {
        alive();
        parts.push(x);
      }
      return new Uint8Array(Buffer.concat(parts));
    });
  }

  /** Gives up on the server once it's been silent for too long. */
  private async soon<T>(work: (signal: AbortSignal, alive: () => void) => Promise<T>): Promise<T> {
    const stalled = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stalled.abort(), STALL_MS);
    };
    alive();
    try {
      return await work(AbortSignal.any([this.ctl.signal, stalled.signal]), alive);
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * What to add to the times of a piece that the server began anew with, and of those that come after it. `was` and `now` are
 * its clocks when the file was begun and now, and `asked` is when this piece should begin: it can be a little sooner. If
 * that's not what comes out, the server has it wrong, and it begins where it should.
 */
function beginsAt(piece: Uint8Array, tracks: Track[], was: PerTrack, now: PerTrack, asked: number): PerTrack {
  const by: PerTrack = new Map(tracks.map(({ id }) => [id, Math.round((now.get(id) ?? 0) - (was.get(id) ?? 0))]));
  const [{ id, scale }] = tracks;
  const begins = ((timesOf(piece).get(id)?.from ?? 0) + by.get(id)!) / scale;
  const off = begins < asked + 1 && begins > asked - BACK_S ? 0 : asked - begins;
  return new Map(tracks.map((t) => [t.id, by.get(t.id)! + Math.round(off * t.scale)]));
}

/** When the tracks of a piece in the file begin and end, without reading the video in it. */
async function timesIn(from: (at: number, n: number) => Promise<Uint8Array>, at: number, size: number): Promise<Put['times']> {
  const all: Put['times'] = new Map();
  for (const end = at + size; at < end; ) {
    const v = new DataView((await from(at, 16)).slice().buffer);
    const lasts = v.getUint32(0) === 1 ? Number(v.getBigUint64(8)) : v.getUint32(0);
    if (lasts < 8) break;
    if (v.getUint32(4) === MOOF) for (const [id, x] of timesOf(await from(at, lasts))) all.set(id, { from: all.get(id)?.from ?? x.from, to: x.to });
    at += lasts;
  }
  return all;
}
const MOOF = 0x6d6f6f66;

/** What's here of it from before. */
async function begun(file: fs.promises.FileHandle) {
  const { size } = await file.stat();
  const start = new Uint8Array(Math.min(size, 1 << 20));
  const { bytesRead } = await file.read(start, 0, start.length, 0);
  return readBegun(start.subarray(0, bytesRead), size);
}
