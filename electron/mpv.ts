// Thin wrapper around an mpv child process controlled through its JSON IPC
// named pipe. Emits:
//   'prop'  (name, value)  for observed property changes
//   'event' (msg)          for every mpv event (file-loaded, end-file, client-message, seek, ...)
//   'exit'  (code)         when the process ends
import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import { EventEmitter } from 'node:events';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

export class Mpv extends EventEmitter {
  private proc?: ChildProcess;
  private sock?: net.Socket;
  private buf = '';
  private reqId = 0;
  private pending = new Map<number, Pending>();
  private spawnError?: Error;
  private observeId = 0;
  readonly pipe = `\\\\.\\pipe\\marquee-mpv-${process.pid}-${Date.now()}`;
  alive = false;

  get pid() {
    return this.proc?.pid;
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
    this.alive = true;
    this.proc.on('error', (e) => {
      this.spawnError = e;
      this.alive = false;
    });
    this.proc.on('exit', (code) => {
      this.alive = false;
      this.sock?.destroy();
      for (const p of this.pending.values()) p.reject(new Error('mpv exited'));
      this.pending.clear();
      this.emit('exit', code);
    });

    for (let i = 0; i < 100; i++) {
      if (this.spawnError) throw new Error(`Could not start mpv (${this.exe}): ${this.spawnError.message}`);
      if (!this.alive) throw new Error('mpv exited during startup');
      try {
        await this.connect();
        return;
      } catch {
        await sleep(100);
      }
    }
    this.kill();
    throw new Error('Timed out connecting to mpv');
  }

  private connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const sock = net.connect(this.pipe);
      sock.once('connect', () => {
        this.sock = sock;
        sock.setEncoding('utf8');
        sock.on('data', (d: string) => this.onData(d));
        sock.on('error', () => undefined);
        resolve();
      });
      sock.once('error', reject);
    });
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
        this.emit('event', msg);
      }
    }
  }

  /** Send a command; `cmd` is either a positional array or a named-argument object. */
  send<T = unknown>(cmd: unknown[] | Record<string, unknown>): Promise<T> {
    if (!this.sock || !this.alive) return Promise.reject(new Error('mpv not running'));
    const request_id = ++this.reqId;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(request_id, { resolve: resolve as (v: unknown) => void, reject });
      this.sock!.write(JSON.stringify({ command: cmd, request_id }) + '\n');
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

  /** Resolve on the next event matching `pred`, or reject after `ms`. */
  waitFor(pred: (msg: any) => boolean, ms: number): Promise<any> {
    return new Promise((resolve, reject) => {
      const onEvent = (msg: any) => {
        if (pred(msg)) {
          cleanup();
          resolve(msg);
        }
      };
      const onExit = () => {
        cleanup();
        reject(new Error('mpv exited'));
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('Timed out waiting for mpv'));
      }, ms);
      const cleanup = () => {
        clearTimeout(timer);
        this.off('event', onEvent);
        this.off('exit', onExit);
      };
      this.on('event', onEvent);
      this.on('exit', onExit);
    });
  }

  kill() {
    try {
      this.proc?.kill();
    } catch {
      /* ignore */
    }
  }
}
