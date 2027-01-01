// Reads a film and decodes its sound beside the page, which asks for the next part whenever it has room for one (own.ts).
import { indexOf, type Read } from '../../film';
import { NoParts, partsOf } from '../../parts';
import { Decoder, decoders } from './decoder';
import { framesOf } from './frames';
import { Splice } from './splice';

export type Ask =
  /** `sound`: which of the file's sound tracks, and what the server says it is. `near`: it may begin with the key frame before `at` if that's no further back. */
  | { type: 'open'; url: string; wasm: string; sound: number; codec: string; at: number; near: number; seconds: number }
  /** So many seconds more. `at`: from the key frame before there, and not from where the last one ended. */
  | { type: 'next'; turn: number; at?: number; seconds: number };

export type Answer =
  /** `from`: where it begins, in seconds. */
  | { type: 'open'; picture: string; start: Uint8Array; from: number }
  /** `start`: what has to go before the first sound. */
  | { type: 'next'; turn: number; picture?: Uint8Array; sound?: Uint8Array; start?: Uint8Array; until: number; over: boolean }
  /** `lost`: the file doesn't come at the moment. Otherwise it's one that can't be played this way. */
  | { type: 'wrong'; turn: number; lost: boolean; why: string };

const say = (a: Answer) => {
  const parts = a.type === 'next' ? [a.picture, a.sound, a.start] : a.type === 'open' ? [a.start] : [];
  self.postMessage(a, { transfer: parts.flatMap((p) => (p ? [p.buffer] : [])) });
};

/** The file doesn't come. */
class Lost extends Error {}
const readFrom = (url: string, stopped: AbortSignal): Read => {
  const read = partsOf(url, stopped);
  const lost = (e: any) => (e instanceof NoParts ? e : new Lost(e?.message));
  return Object.assign(
    (from: number, to: number) =>
      read(from, to).catch((e) => {
        throw lost(e);
      }),
    {
      async *flowing(from: number, to: number) {
        try {
          yield* read.flowing!(from, to);
        } catch (e) {
          throw lost(e);
        }
      },
    },
  );
};

let url = '';
let splice: Splice | undefined;
let told = false;
let reading = new AbortController();
/** One after the other. A place that's asked for ends what's being read. */
let last: Promise<void> = Promise.resolve();

async function open(a: Extract<Ask, { type: 'open' }>) {
  url = a.url;
  const wasm = WebAssembly.compileStreaming(fetch(a.wasm)).catch(async () => WebAssembly.compile(await (await fetch(a.wasm)).arrayBuffer()));
  wasm.catch(() => undefined);
  const read = readFrom(url, reading.signal);
  const film = framesOf(await indexOf(read), a.sound, a.codec);
  if (!film) throw new Error('This film can’t be read here');
  splice = new Splice(film, new Decoder(await decoders(await wasm), film.codec, film.channels), read);
  splice.from(a.at);
  const from = a.at - splice.start <= a.near ? splice.start : a.at;
  say({ type: 'open', picture: splice.pictureType, start: splice.pictureStart, from });
  await next(0, a.seconds, from);
}

/** `to`: as far as there, and so many seconds more. */
async function next(turn: number, seconds: number, to?: number) {
  const { picture, sound, until, over } = await splice!.next(seconds + (to == null ? 0 : Math.max(0, to - splice!.start)));
  const start = sound && !told ? splice!.soundStart : undefined;
  if (start) told = true;
  say({ type: 'next', turn, picture, sound, start, until, over });
}

self.onmessage = ({ data }: MessageEvent<Ask>) => {
  const turn = data.type === 'open' ? 0 : data.turn;
  if (data.type === 'next' && data.at != null) {
    reading.abort();
    reading = new AbortController();
  }
  const { signal } = reading;
  last = last.then(async () => {
    if (signal.aborted) return;
    try {
      if (data.type === 'open') return await open(data);
      if (!splice) return;
      if (data.at != null) splice.from(data.at, readFrom(url, signal));
      await next(turn, data.seconds, data.at);
    } catch (e) {
      if (signal.aborted) return;
      say({ type: 'wrong', turn, lost: e instanceof Lost, why: (e as Error)?.message || String(e) });
    }
  });
};
