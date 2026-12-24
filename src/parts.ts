// A file read in parts from its address: the server's, or a downloaded one's.
import type { Read } from './film';

/** An answer has to come within this. */
const ANSWER_MS = 15_000;

/** There are no parts to be had of this file. */
export class NoParts extends Error {}

/** Reads the file at an address until `stopped`. Throws NoParts when it can only be had whole, or not at all. */
export function partsOf(url: string, stopped: AbortSignal): Read {
  return (from, to) =>
    within(ANSWER_MS, stopped, async (signal, stop) => {
      const r = await fetch(url, { headers: { Range: `bytes=${from}-${to - 1}` }, cache: 'no-store', signal });
      if (r.status === 206) return new Uint8Array(await r.arrayBuffer());
      stop(); // it may be sending the whole file
      if (r.status === 416) return new Uint8Array(); // the file ends before this
      if (r.status >= 500 || r.status === 429) throw new Error(`The server answered ${r.status}`);
      throw new NoParts();
    });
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
