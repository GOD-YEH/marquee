// Fetches one large file to disk, by way of "<name>.part". One that was cut off goes on from where it
// stopped. If the server's file has changed since, it starts over, so two files never end up in one:
// the server is asked to compare (`stamp`), and the size has to be the same. The same rules as
// Android's core/Fetch.kt.
import fs from 'node:fs';
import path from 'node:path';

export type Fetched =
  | { kind: 'done'; size: number }
  /** The connection was lost, or the server is busy (`status`, else 0). `moved`: some of the file came down before that. */
  | { kind: 'dropped'; moved: boolean; status: number }
  /** It can't be fetched, and trying again by itself wouldn't help: the server says no, the disk is full, or it can't be written to. */
  | { kind: 'failed'; why: 'server'; status: number }
  | { kind: 'failed'; why: 'space' | 'disk' }
  /** Only for a smaller copy: the server doesn't make one. */
  | { kind: 'failed'; why: 'copy' }
  | { kind: 'cancelled' };

/** No data for this long means the connection has stalled: it's dropped, to try again. */
const STALL_MS = 60_000;
const TELL_MS = 500;
/**
 * What came down goes onto the disk for good each time this much has. After a crash or a power cut the
 * end of a partial file can be blank, so then this much of it is fetched again (cutLooseEnd).
 */
export const LOOSE_BYTES = 32e6;

interface Options {
  url: string;
  headers: Record<string, string>;
  target: string;
  /** What told the file apart, and how large it was, the last time the server answered (onAnswer). */
  stamp?: string;
  size?: number;
  /** How much room there is for it, in bytes. */
  room: () => Promise<number>;
  /** The server answered: the file's whole size (0 when it didn't say), and its stamp. */
  onAnswer: (total: number, stamp?: string) => void;
  /** How far it is, about twice a second. */
  onBytes: (bytes: number, total: number) => void;
}

export class FileFetch {
  private ctl = new AbortController();
  private cancelled = false;
  private moved = false;
  private stall?: NodeJS.Timeout;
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
    try {
      await fs.promises.mkdir(path.dirname(this.o.target), { recursive: true });
    } catch (e) {
      return onDisk(e);
    }
    // Twice at most: once more from the start when what's here turns out to be of no use.
    return (await this.attempt()) ?? (await this.attempt()) ?? { kind: 'dropped', moved: false, status: 0 };
  }

  /** Null when it has to start over. */
  private async attempt(): Promise<Fetched | null> {
    const have = await sizeOf(this.part);
    if (this.cancelled) return { kind: 'cancelled' };
    try {
      this.alive();
      const res = await fetch(this.o.url, {
        headers: {
          ...this.o.headers,
          // The file as it is: a server that packs what it sends can't go on from the middle.
          'Accept-Encoding': 'identity',
          ...(have > 0 && { Range: `bytes=${have}-` }),
          ...(have > 0 && this.o.stamp && { 'If-Range': this.o.stamp }),
        },
        signal: this.ctl.signal,
      });
      return await this.take(res, have);
    } catch {
      return this.cancelled ? { kind: 'cancelled' } : { kind: 'dropped', moved: this.moved, status: 0 };
    } finally {
      clearTimeout(this.stall);
    }
  }

  private alive() {
    clearTimeout(this.stall);
    this.stall = setTimeout(() => this.ctl.abort(), STALL_MS);
  }

  private async take(res: Response, have: number): Promise<Fetched | null> {
    const leave = () => res.body?.cancel().catch(() => undefined);
    // Nothing comes after what's here: it was all here already, or the file is a shorter one now.
    if (res.status === 416 && have > 0) {
      await leave();
      return Number(/\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1]) === have ? this.finish() : this.startOver();
    }
    if (!res.ok) {
      await leave();
      return isBusy(res.status) ? { kind: 'dropped', moved: false, status: res.status } : { kind: 'failed', why: 'server', status: res.status };
    }
    // The server may send the whole file, although it was asked for the rest.
    const range = res.status === 206 ? /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(res.headers.get('content-range') ?? '') : null;
    const from = Number(range?.[1] ?? 0);
    const length = Number(res.headers.get('content-length')) || 0;
    const whole = Number(range?.[2]) || (length > 0 ? from + length : 0);
    if ((res.status === 206 && !range) || (from > 0 && (from !== have || (this.o.size && whole && whole !== this.o.size)))) {
      await leave();
      return this.startOver();
    }
    if (whole - from > (await this.o.room())) {
      await leave();
      return { kind: 'failed', why: 'space' };
    }
    this.o.onAnswer(whole, stampOf(res));

    let out: fs.promises.FileHandle;
    try {
      out = await fs.promises.open(this.part, from > 0 ? 'a' : 'w');
    } catch (e) {
      await leave();
      return onDisk(e);
    }
    let bytes = from;
    let safe = from;
    let told = Date.now();
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        this.alive();
        // What goes wrong here is the disk, not the connection.
        try {
          for (let at = 0; at < chunk.length; ) at += (await out.write(chunk, at)).bytesWritten;
          bytes += chunk.length;
          if (bytes - safe >= LOOSE_BYTES) {
            await out.datasync();
            safe = bytes;
          }
        } catch (e) {
          return onDisk(e);
        }
        this.moved = true;
        if (Date.now() - told >= TELL_MS) {
          told = Date.now();
          this.o.onBytes(bytes, whole);
        }
      }
      if (this.cancelled) return { kind: 'cancelled' };
      if (whole > 0 && bytes < whole) return { kind: 'dropped', moved: this.moved, status: 0 };
      // On the disk for good before it gets its name.
      try {
        await out.sync();
      } catch (e) {
        return onDisk(e);
      }
    } finally {
      await out.close().catch(() => undefined);
    }
    return this.finish();
  }

  private async startOver(): Promise<Fetched | null> {
    try {
      await fs.promises.rm(this.part, { force: true });
      return null;
    } catch (e) {
      return onDisk(e);
    }
  }

  private async finish(): Promise<Fetched> {
    try {
      await patiently(() => fs.promises.rename(this.part, this.o.target));
      return { kind: 'done', size: await sizeOf(this.o.target) };
    } catch (e) {
      return onDisk(e);
    }
  }
}

/** The partial file of `target`, after the app was cut off in the middle of it: its end may never have reached the disk. */
export async function cutLooseEnd(target: string) {
  const part = `${target}.part`;
  const size = await sizeOf(part);
  if (size > 0) await fs.promises.truncate(part, Math.max(0, size - LOOSE_BYTES)).catch(() => undefined);
}

/** How much of `target` has come down so far. */
export const partSize = (target: string) => sizeOf(`${target}.part`);

/** Virus scanners hold on to a file for a moment after it's written, and Windows won't move or delete it until they let go. */
export async function patiently<T>(change: () => Promise<T>): Promise<T> {
  for (let n = 0; ; n++) {
    try {
      return await change();
    } catch (e: any) {
      if (n >= 6 || !['EBUSY', 'EPERM', 'EACCES'].includes(e?.code)) throw e;
      await new Promise((r) => setTimeout(r, 50 * 2 ** n));
    }
  }
}

export const onDisk = (e: any): Fetched => ({ kind: 'failed', why: e?.code === 'ENOSPC' || e?.code === 'EDQUOT' ? 'space' : 'disk' });

/** The server may well answer a little later. */
export const isBusy = (status: number) => status >= 500 || status === 408 || status === 429;

/** 0 for a file that isn't there. */
export const sizeOf = (file: string) => fs.promises.stat(file).then((s) => s.size, () => 0);

/** What tells this version of the file apart from others. A weak ETag doesn't promise the same bytes. */
export function stampOf(res: Response): string | undefined {
  const tag = res.headers.get('etag');
  return (tag && !tag.startsWith('W/') ? tag : res.headers.get('last-modified')) ?? undefined;
}

/** How fast a file comes down, evened out over some seconds. */
export class Speed {
  private since = 0;
  private at = 0;
  private bytes = 0;
  private rate = 0;

  /** `bytes` are here at `now` (ms). Returns bytes a second, or 0 while that can't be told yet. */
  add(now: number, bytes: number): number {
    const passed = now - this.at;
    if (!this.since || bytes < this.bytes) {
      this.since = now;
      this.rate = 0;
    } else if (passed > 0) {
      const just = ((bytes - this.bytes) * 1000) / passed;
      this.rate = this.rate ? this.rate + (just - this.rate) * (1 - Math.exp(-passed / 5000)) : just;
    }
    this.at = now;
    this.bytes = bytes;
    return now - this.since < 2_000 ? 0 : Math.trunc(this.rate);
  }
}

/** How long to wait before trying again after `tries` in a row that brought nothing, in ms: 5 s, doubling to five minutes. */
export const retryAfter = (tries: number) => Math.min(5_000 * 2 ** Math.max(0, tries - 1), 300_000);
