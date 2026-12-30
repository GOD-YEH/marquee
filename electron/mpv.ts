// Thin wrapper around an mpv child process controlled through its JSON IPC
// named pipe. Emits:
//   'prop'  (name, value)  for observed property changes
//   'event' (msg)          for every mpv event (file-loaded, end-file, client-message, seek, ...)
//   'gone'                 when it can't be used any more: its pipe has closed, which comes before
//                          its process has ended (see `ended`)
import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import { EventEmitter } from 'node:events';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

/** How long mpv may take to start: a slow disk, and a virus scanner reading all of it the first time. */
const START_MS = 30_000;
/** How long it may take to end by itself. */
const QUIT_MS = 3_000;

/** The file mpv's events are about, by its number in mpv's playlist, and how far it has got. */
interface Opened {
  id: number;
  open: boolean;
  /** Its first picture has been drawn. */
  drawn: boolean;
  /** Why mpv let go of it: "eof", "stop", "error"… */
  ended?: string;
  /** What went wrong with it. */
  error?: string;
}

let started = 0;

export class Mpv extends EventEmitter {
  private proc?: ChildProcess;
  private sock?: net.Socket;
  private buf = '';
  private reqId = 0;
  private pending = new Map<number, Pending>();
  private spawnError?: Error;
  private observeId = 0;
  private file: Opened = { id: 0, open: false, drawn: false };
  /** How many times it has begun playing: after opening a file, and after every move in it. */
  private begun = 0;
  readonly pipe = `\\\\.\\pipe\\marquee-mpv-${process.pid}-${Date.now()}-${++started}`;
  /** It can be used: it has started, and its pipe is open. */
  alive = false;
  /** Its process is there. */
  private running = false;
  private forced = false;
  private atExit!: (byItself: boolean) => void;
  /** Resolves once its process has ended, to whether it ended as it should: told to, or closed from its own window. */
  readonly ended = new Promise<boolean>((resolve) => (this.atExit = resolve));

  get pid() {
    return this.proc?.pid;
  }

  /** The file was stopped rather than played to its end, and no other has taken its place. */
  get stopped() {
    return this.file.ended === 'stop';
  }

  constructor(private exe: string, private args: string[]) {
    super();
  }

  async start(): Promise<void> {
    this.proc = spawn(
      this.exe,
      [...this.args, `--input-ipc-server=${this.pipe}`, '--idle=yes', '--force-window=yes'],
      { stdio: 'ignore' },
    );
    this.alive = this.running = true;
    this.proc.on('error', (e) => {
      this.spawnError = e;
      this.over(false);
    });
    this.proc.on('exit', (code) => this.over(code === 0 || this.forced));

    for (const end = Date.now() + START_MS; Date.now() < end; ) {
      if (this.spawnError) throw new Error(`The video player couldn’t start (${this.spawnError.message}).`);
      if (!this.alive) throw new Error('The video player closed while it was starting.');
      try {
        await this.connect();
        return;
      } catch {
        await sleep(5); // a key pressed in its window before we're there is lost
      }
    }
    this.kill();
    throw new Error('The video player is taking too long to start.');
  }

  private connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const sock = net.connect(this.pipe);
      sock.once('connect', () => {
        this.sock = sock;
        sock.setEncoding('utf8');
        sock.on('data', (d: string) => this.onData(d));
        sock.on('error', () => undefined);
        sock.on('close', () => this.letGo());
        resolve();
      });
      sock.once('error', reject);
    });
  }

  private letGo() {
    if (!this.alive) return;
    this.alive = false;
    this.sock?.destroy();
    for (const p of this.pending.values()) p.reject(new Error('mpv exited'));
    this.pending.clear();
    this.emit('gone');
  }

  private over(asItShould: boolean) {
    this.running = false;
    this.letGo();
    this.atExit(asItShould);
  }

  private onData(chunk: string) {
    this.buf += chunk;
    let nl: number;
    while ((nl = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, nl).trim();
      this.buf = this.buf.slice(nl + 1);
      if (!line) continue;
      let msg: any;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (typeof msg.request_id === 'number' && this.pending.has(msg.request_id)) {
        const p = this.pending.get(msg.request_id)!;
        this.pending.delete(msg.request_id);
        if (msg.error === 'success') p.resolve(msg.data);
        else p.reject(new Error(`mpv: ${msg.error}`));
      } else if (msg.event) {
        if (msg.event === 'property-change') this.emit('prop', msg.name, msg.data);
        else this.follow(msg);
        this.emit('event', msg);
      }
    }
  }

  /**
   * Send a command; `cmd` is either a positional array or a named-argument object. mpv does one after the other, so one
   * that may take long goes beside them (`aside`).
   */
  send<T = unknown>(cmd: unknown[] | Record<string, unknown>, aside = false): Promise<T> {
    if (!this.sock || !this.alive) return Promise.reject(new Error('mpv not running'));
    const request_id = ++this.reqId;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(request_id, { resolve: resolve as (v: unknown) => void, reject });
      this.sock!.write(JSON.stringify({ command: cmd, request_id, ...(aside && { async: true }) }) + '\n');
    });
  }

  command(...args: unknown[]) {
    return this.send(args);
  }

  get<T = unknown>(prop: string) {
    return this.send<T>(['get_property', prop]);
  }

  set(prop: string, value: unknown) {
    return this.send(['set_property', prop, value]);
  }

  observe(prop: string) {
    return this.send(['observe_property', ++this.observeId, prop]);
  }

  private follow(msg: any) {
    if (msg.event === 'start-file') this.file = { id: msg.playlist_entry_id, open: false, drawn: false };
    else if (msg.event === 'file-loaded') this.file.open = true;
    else if (msg.event === 'playback-restart') {
      this.begun++;
      this.file.drawn = this.file.open;
    } else if (msg.event === 'end-file' && msg.playlist_entry_id === this.file.id) {
      this.file.ended = msg.reason;
      if (msg.reason === 'error') this.file.error = msg.file_error || 'unknown error';
    }
  }

  /**
   * Opens a file in place of the one before and resolves to its number once it's open. By number,
   * because the one before may still be opening, and its events come first.
   */
  async open(url: string, options: Record<string, string>, ms: number): Promise<number> {
    const { playlist_entry_id: id } = await this.send<{ playlist_entry_id: number }>({ name: 'loadfile', url, flags: 'replace', options });
    await this.until(() => {
      if (this.file.id === id && this.file.error) throw new Error(this.file.error);
      return this.file.id > id || (this.file.id === id && this.file.open);
    }, ms);
    return id;
  }

  /** Resolves once a file's first picture is there (or another file has taken its place). */
  drawn(id: number, ms: number): Promise<void> {
    return this.until(() => this.file.id !== id || this.file.drawn, ms);
  }

  /** Moves to the key frame before `at` seconds, which is shown at once, and resolves once it's there. */
  async near(at: number, ms: number): Promise<void> {
    const was = this.begun;
    const going = this.until(() => this.begun > was, ms);
    going.catch(() => undefined);
    await this.command('seek', at, 'absolute+keyframes');
    await going;
  }

  /** Reads the open file again from `at` seconds, as if nothing of it were here yet, and resolves once it has begun there. */
  async readFrom(at: number, ms: number): Promise<void> {
    const was = this.begun;
    const going = this.until(() => this.begun > was, ms);
    going.catch(() => undefined); // looked at below; a command may fail first
    await this.command('drop-buffers');
    await this.command('seek', at, 'absolute+exact');
    await going;
  }

  /** Resolves once `test` says so: it's asked now and after every event. Rejects when it throws, after `ms`, or when mpv goes away. */
  private until(test: () => boolean, ms: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const done = (then: () => void) => {
        clearTimeout(timer);
        this.off('event', look);
        this.off('gone', gone);
        then();
      };
      const look = () => {
        try {
          if (test()) done(resolve);
        } catch (e) {
          done(() => reject(e));
        }
      };
      const gone = () => done(() => reject(new Error('mpv exited')));
      const timer = setTimeout(() => done(() => reject(new Error('it took too long'))), ms);
      this.on('event', look);
      this.on('gone', gone);
      look();
    });
  }

  /** Ends it, by force if it takes too long. */
  quit() {
    if (!this.running) return;
    this.command('quit').catch(() => undefined); // it may be ending already
    setTimeout(() => this.kill(), QUIT_MS).unref();
  }

  kill() {
    if (!this.running) return;
    this.forced = true;
    try {
      this.proc?.kill();
    } catch {
      /* ignore */
    }
  }
}
