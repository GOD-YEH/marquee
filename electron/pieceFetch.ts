// Fetches the smaller copy of a video that the server makes (electron/smaller.ts), by way of "<name>.part": piece by piece,
// as fast as they're made, into one file (electron/pieces.ts). One that was cut off goes on from the piece after the last
// one that's here, unless the server makes them differently by now: then it starts over. The same rules as Android's
// core/PieceFetch.kt.
import fs from 'node:fs';
import path from 'node:path';
import { isBusy, LOOSE_BYTES, onDisk, patiently, sizeOf, type Fetched } from './fileFetch';
import { contentOf, indexOf, indexSize, readBegun, readHead, readList, type Pieces } from './pieces';

/** A server needs its time for a piece, most of all for the first one: longer than this without a word means it's gone. */
const STALL_MS = 120_000;
/** A file can end a little before the library says it does. Then the server has nothing for its last seconds. */
const NEAR_THE_END_S = 20;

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

  private async fill(out: fs.promises.FileHandle, { urls, seconds }: Pieces, head: Uint8Array): Promise<Fetched> {
    const { tracks, packed } = readHead(head)!;
    // What goes wrong with the file is the disk, not the server.
    const onto = async (data: Uint8Array, at: number) => {
      for (let n = 0; n < data.length; ) n += (await out.write(data, n, data.length - n, at + n)).bytesWritten;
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
      await onto(indexOf(tracks, seconds, sizes, false), head.length);
    } catch (e) {
      return onDisk(e);
    }
    const length = seconds.reduce((a, b) => a + b, 0);
    let time = seconds.slice(0, sizes.length).reduce((a, b) => a + b, 0);
    let safe = end;
    for (let i = sizes.length; i < urls.length; i++) {
      const content = await this.piece(urls[i], i > 0 && length - time < NEAR_THE_END_S);
      if (this.cancelled) return { kind: 'cancelled' };
      if (!content) break; // the film is over
      const size = content.reduce((n, x) => n + x.length, 0);
      if (size > (await this.o.room())) return { kind: 'failed', why: 'space' };
      try {
        let at = end;
        for (const x of content) {
          await onto(x, at);
          at += x.length;
        }
        // Only what's here counts as here.
        if (at - safe >= LOOSE_BYTES) {
          await out.datasync();
          safe = at;
        }
        sizes.push(size);
        end = at;
        await onto(indexOf(tracks, seconds, sizes, false), head.length);
      } catch (e) {
        return onDisk(e);
      }
      this.moved = true;
      time += seconds[i];
      this.o.onBytes(end, Math.round((end * length) / time));
    }
    try {
      await onto(indexOf(tracks, seconds, sizes, true), head.length);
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
  private async piece(url: string, last: boolean): Promise<Uint8Array[] | undefined> {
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

/** What's here of it from before. */
async function begun(file: fs.promises.FileHandle) {
  const { size } = await file.stat();
  const start = new Uint8Array(Math.min(size, 1 << 20));
  const { bytesRead } = await file.read(start, 0, start.length, 0);
  return readBegun(start.subarray(0, bytesRead), size);
}
