// A file read in parts from its address: the server's, or a downloaded one's.
import { indexOf, type Index, type Read } from './film';

/** An answer has to come within this. */
const ANSWER_MS = 15_000;

/** There are no parts to be had of this file. */
export class NoParts extends Error {}

/** Reads the file at an address until `stopped`. Throws NoParts when it can only be had whole, or not at all. */
export function partsOf(url: string, stopped: AbortSignal): Read {
  const ask = async (from: number, to: number, signal: AbortSignal, stop: () => void) => {
    const r = await fetch(url, { headers: { Range: `bytes=${from}-${to - 1}` }, cache: 'no-store', signal });
    if (r.status === 206) return r;
    stop(); // it may be sending the whole file
    if (r.status === 416) return undefined; // the file ends before this
    if (r.status >= 500 || r.status === 429) throw new Error(`The server answered ${r.status}`);
    throw new NoParts();
  };
  const whole = (from: number, to: number) =>
    within(ANSWER_MS, stopped, async (signal, stop) => new Uint8Array((await (await ask(from, to, signal, stop))?.arrayBuffer()) ?? []));
  /** Each bit of it has to come within the time. */
  async function* flowing(from: number, to: number) {
    const request = new AbortController();
    const stop = () => request.abort();
    if (stopped.aborted) stop();
    stopped.addEventListener('abort', stop);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = <T>(answer: Promise<T>) => {
      clearTimeout(timer);
      timer = setTimeout(stop, ANSWER_MS);
      return answer;
    };
    try {
      const body = (await soon(ask(from, to, request.signal, stop)))?.body?.getReader();
      for (;;) {
        const { done = true, value } = body ? await soon(body.read()) : {};
        if (done) return;
        yield value!;
      }
    } finally {
      clearTimeout(timer);
      stopped.removeEventListener('abort', stop);
      stop();
    }
  }
  return Object.assign(whole, { flowing });
}

/** The indexes of what's open, by address: the subtitles, the timeline's pictures and the player each need a video's. */
const known = new Map<string, Promise<Index | undefined>>();

/** The index of the file at an address, read once for everyone who asks. */
export async function indexAt(url: string, stopped: AbortSignal): Promise<Index | undefined> {
  const others = known.get(url);
  if (others)
    try {
      return await others;
    } catch {
      // Whoever asked may only have stopped, so it's asked again.
    }
  const own = indexOf(partsOf(url, stopped));
  known.set(url, own);
  const forget = () => void (known.get(url) === own && known.delete(url));
  // The next time it may be another file.
  stopped.addEventListener('abort', forget);
  own.catch(forget);
  return own;
}

/** Has a request take no longer than so long, nor longer than something else lets it. */
export async function within<T>(ms: number, stopped: AbortSignal, ask: (signal: AbortSignal, stop: () => void) => Promise<T>): Promise<T> {
  const request = new AbortController();
  const stop = () => request.abort();
  if (stopped.aborted) stop();
  stopped.addEventListener('abort', stop);
  const timer = setTimeout(stop, ms);
  try {
    return await ask(request.signal, stop);
  } finally {
    clearTimeout(timer);
    stopped.removeEventListener('abort', stop);
  }
}
