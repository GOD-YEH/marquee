// The decoder for Dolby and DTS sound (decoders/sound.c), as WebAssembly.

/** What it gives to the page, by the names it has there. */
interface Exports {
  memory: WebAssembly.Memory;
  _initialize?(): void;
  sound_open(codec: number, channels: number): number;
  sound_close(s: number): void;
  sound_reset(s: number): void;
  sound_decode(s: number, data: number, size: number): number;
  sound_silence(s: number, count: number, before: number): number;
  sound_drop(s: number, count: number): void;
  sound_undo(s: number, count: number): void;
  sound_rate(s: number): number;
  sound_channels(s: number): number;
  sound_bits(s: number): number;
  sound_count(s: number): number;
  sound_block(s: number, last: number): number;
  sound_bytes(s: number): number;
  sound_setup(s: number): number;
  sound_memory(size: number): number;
  sound_free(at: number): void;
}

/** FFmpeg can't do anything outside of its own memory: whatever it asks for there is answered with "no". */
export async function decoders(wasm: WebAssembly.Module): Promise<Exports> {
  const imports: WebAssembly.Imports = {};
  for (const { module, name, kind } of WebAssembly.Module.imports(wasm)) if (kind === 'function') (imports[module] ??= {})[name] = () => 52;
  const { exports } = await WebAssembly.instantiate(wasm, imports);
  const e = exports as unknown as Exports;
  e._initialize?.();
  return e;
}

/** A STREAMINFO's size. */
const SETUP = 34;

export class Decoder {
  private s: number;
  private room = 64 * 1024;
  private memory: number;

  constructor(
    private e: Exports,
    codec: number,
    channels: number,
  ) {
    this.s = e.sound_open(codec, channels);
    this.memory = e.sound_memory(this.room);
    if (!this.s || !this.memory) throw new Error('No decoder for this sound');
  }

  /** How many samples a piece makes for each channel: none when it's broken. */
  decode(data: Uint8Array): number {
    const { e } = this;
    if (data.length > this.room) {
      e.sound_free(this.memory);
      this.memory = e.sound_memory((this.room = data.length * 2));
    }
    new Uint8Array(e.memory.buffer).set(data, this.memory);
    const got = e.sound_decode(this.s, this.memory, data.length);
    if (got < 0) throw new Error('This sound changes in the middle');
    return got;
  }
  /** So many silent samples before the last `before` of those that are waiting. */
  silence(count: number, before = 0) {
    this.e.sound_silence(this.s, count, before);
  }
  /** Lets go of the first ones waiting. */
  drop(count: number) {
    this.e.sound_drop(this.s, count);
  }
  /** And of the last. */
  undo(count: number) {
    this.e.sound_undo(this.s, count);
  }

  /** The next block as FLAC, and how many samples are in it. `last`: however few are left. */
  block(last = false): { data: Uint8Array; samples: number } | undefined {
    const { e, s } = this;
    const waiting = this.waiting;
    const size = e.sound_block(s, last ? 1 : 0);
    if (size < 0) throw new Error('This sound can’t be packed');
    return size ? { data: this.copy(e.sound_bytes(s), size), samples: waiting - this.waiting } : undefined;
  }
  get setup() {
    return this.copy(this.e.sound_setup(this.s), SETUP);
  }
  private copy(at: number, size: number) {
    return new Uint8Array(this.e.memory.buffer).slice(at, at + size);
  }

  /** How many samples a second it has, 0 until something has been decoded. */
  get rate() {
    return this.e.sound_rate(this.s);
  }
  get channels() {
    return this.e.sound_channels(this.s);
  }
  get bits() {
    return this.e.sound_bits(this.s);
  }
  get waiting() {
    return this.e.sound_count(this.s);
  }

  reset() {
    this.e.sound_reset(this.s);
  }
  close() {
    this.e.sound_close(this.s);
    this.e.sound_free(this.memory);
  }
}
