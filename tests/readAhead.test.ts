import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ReadAhead } from '../electron/readAhead';
import { el, flat, HEAD, num } from './support/films';

const MB = 1024 * 1024;
const at = (i: number) => (i * 7 + (i >> 10) * 13 + (i >> 20) * 101) & 255;

/** A server with one large file, whose connection can be held up, cut, or slowed down. */
class Server {
  /** Where each request began. */
  asked: number[] = [];
  open = 0;
  sent = 0;
  /** Nothing more is sent while this is true. */
  held = false;
  /** Requests fail. */
  gone = false;
  status = 206;
  stamp = 'Mon, 01 Jan 2024 00:00:00 GMT';
  /** Each request ends after so much, as when a connection is lost. */
  breaksAfter = Infinity;
  /** What the file begins with, instead of what `at` makes. */
  start = new Uint8Array();
  /** So much comes at a time. */
  piece = 100_000;
  private let?: () => void;
  constructor(public size: number) {}

  ask = async (_url: string, range: string, signal: AbortSignal): Promise<Response> => {
    const from = Number(/^bytes=(\d+)-/.exec(range)![1]);
    this.asked.push(from);
    if (this.gone) throw new Error('unreachable');
    if (this.status !== 206) return new Response(this.status === 200 ? 'whole' : null, { status: this.status });
    let next = from;
    let over = false;
    this.open++;
    const done = () => !over && ((over = true), this.open--);
    signal.addEventListener('abort', done);
    const body = new ReadableStream<Uint8Array>(
      {
        pull: async (to) => {
          while (this.held && !signal.aborted) await new Promise<void>((r) => ((this.let = r), signal.addEventListener('abort', () => r())));
          if (!((next / this.piece) % 8)) await new Promise((r) => setImmediate(r)); // timers have their turn too
          if (signal.aborted) return to.error(new Error('stopped'));
          if (this.gone || next - from >= this.breaksAfter) return done(), to.error(new Error('cut'));
          const n = Math.min(this.piece, this.size - next, this.breaksAfter - (next - from));
          if (!n) return done(), to.close();
          const bytes = new Uint8Array(n);
          for (let i = 0; i < n; i++) bytes[i] = this.start[next + i] ?? at(next + i);
          to.enqueue(bytes);
          next += n;
          this.sent += n;
        },
      },
      { highWaterMark: 0 },
    );
    return new Response(body, { status: 206, headers: { 'Content-Type': 'video/x-matroska', 'Content-Range': `bytes ${from}-${this.size - 1}/${this.size}`, 'Last-Modified': this.stamp } });
  };
  goOn() {
    this.held = false;
    this.let?.();
  }
}

const URL_ = 'http://nas/Videos/a/stream?static=true&mediaSourceId=a&playSessionId=';
let ahead: ReadAhead | undefined;
afterEach(() => ahead?.close());
const make = (server: Server, most = 24 * MB) => (ahead = new ReadAhead(server.ask, most));
const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
/** Until something is so, for two seconds at most. */
async function until(so: () => boolean, ms = 2000) {
  for (const end = Date.now() + ms; Date.now() < end; await settle(5)) if (so()) return;
  assert.fail(`never came: ${so}`);
}

/** The player: reads what it's given and says when a byte is wrong. */
class Player {
  got = 0;
  private body: ReadableStreamDefaultReader<Uint8Array>;
  constructor(
    public res: Response,
    private from: number,
  ) {
    this.body = res.body!.getReader();
  }
  async read(bytes: number) {
    for (const end = this.got + bytes; this.got < end; ) {
      const { done, value } = await this.body.read();
      if (done) return false;
      for (const i of [0, value.length >> 1, value.length - 1]) assert.equal(value[i], at(this.from + this.got + i), `byte ${this.from + this.got + i}`);
      this.got += value.length;
    }
    return true;
  }
  close = () => this.body.cancel();
}
const early = async (a: ReadAhead, from = 0, bits = 0) => new Player(await a.serve(URL_, bits, `bytes=${from}-`, true), from);
const plays = async (a: ReadAhead, from = 0, bits = 0, session = '1') => new Player(await a.serve(URL_ + session, bits, `bytes=${from}-`), from);

test('the player gets the file as the server has it, byte for byte, and to its end', async () => {
  const server = new Server(3 * MB + 12_345);
  const p = await plays(make(server));
  assert.equal(p.res.status, 206);
  assert.equal(p.res.headers.get('content-range'), `bytes 0-${server.size - 1}/${server.size}`);
  assert.equal(p.res.headers.get('content-length'), String(server.size));
  assert.equal(p.res.headers.get('content-type'), 'video/x-matroska');
  assert.equal(p.res.headers.get('access-control-allow-origin'), '*');
  assert.equal(await p.read(Infinity), false);
  assert.equal(p.got, server.size);
  assert.deepEqual(server.asked, [0]);
});

test('it reads ahead by one request, and no further than it may', async () => {
  const server = new Server(100 * MB);
  const a = make(server);
  const p = await plays(a);
  await p.read(MB);
  await until(() => server.open === 0);
  assert.deepEqual(server.asked, [0]);
  assert.ok(a.kept.bytes >= 24 * MB && a.kept.bytes < 27 * MB, `${a.kept.bytes / MB} MB ahead`);
  // A quarter of it has to be played before the server is asked for more.
  await p.read(3 * MB);
  await settle();
  assert.equal(server.asked.length, 1);
  await p.read(4 * MB);
  await until(() => server.asked.length === 2 && server.open === 0);
  assert.ok(a.kept.bytes >= 24 * MB, `${a.kept.bytes / MB} MB ahead`);
  assert.equal(server.asked[1] >= 25 * MB, true);
});

test('five minutes of a film that takes little are enough', async () => {
  const server = new Server(200 * MB);
  const a = make(server, 512 * MB);
  // 1 Mbit/s: 36 MB in five minutes.
  await (await plays(a, 0, 1_000_000)).read(1);
  await until(() => server.open === 0);
  assert.ok(a.kept.bytes > 35 * MB && a.kept.bytes < 38 * MB, `${a.kept.bytes / MB} MB ahead`);
});

test('a connection that’s lost is made again, on from what’s here, and the player doesn’t notice', async () => {
  const server = new Server(30 * MB);
  server.breaksAfter = 5 * MB;
  const a = make(server);
  const p = await plays(a);
  assert.equal(await p.read(Infinity), false);
  assert.equal(p.got, server.size);
  assert.equal(server.asked.length, 6);
  assert.deepEqual(server.asked, [0, 5, 10, 15, 20, 25].map((n) => n * MB));
});

test('with the server gone what’s here plays on, and more comes once it’s back', async () => {
  const server = new Server(60 * MB);
  const a = make(server);
  const p = await plays(a);
  await p.read(MB);
  await until(() => server.open === 0);
  server.gone = true;
  assert.equal(await p.read(23 * MB), true);
  const more = p.read(4 * MB);
  await settle(700);
  assert.ok(server.asked.length >= 2 && server.asked.length <= 4, `asked ${server.asked.length} times`);
  server.gone = false;
  assert.equal(await more, true);
});

test('when the player asks anew, so does it, without waiting its turn', async () => {
  const server = new Server(60 * MB);
  const a = make(server, 16 * MB);
  const p = await plays(a);
  await p.read(MB);
  await until(() => server.open === 0);
  server.gone = true;
  void p.read(40 * MB).catch(() => undefined);
  await settle(1700); // the next try is two seconds off
  server.gone = false;
  const t = Date.now();
  const again = await plays(a, 20 * MB);
  await again.read(MB);
  assert.ok(Date.now() - t < 400, `${Date.now() - t} ms`);
  await p.close();
});

test('a silent connection is given up', { timeout: 20_000 }, async () => {
  const server = new Server(40 * MB);
  const a = make(server);
  const p = await plays(a);
  await p.read(MB);
  server.held = true;
  const more = p.read(39 * MB - 1);
  const asked = server.asked.length;
  await until(() => server.asked.length > asked, 9500);
  server.goOn();
  assert.equal(await more, true);
});

test('a jump to what’s here asks for nothing, one beyond it starts there', async (t) => {
  const server = new Server(300 * MB);
  const a = make(server);
  const first = await plays(a);
  await first.read(MB);
  await until(() => server.open === 0);
  await first.close();
  const near = await plays(a, 12 * MB + 77);
  await near.read(2 * MB);
  assert.ok(!server.asked.some((x) => x > 0 && x < 24 * MB), `${server.asked}`);
  await near.close();

  const far = await plays(a, 200 * MB + 5);
  await far.read(2 * MB);
  assert.ok(server.asked.includes(200 * MB + 5));
  // The place before keeps its half of the memory for a while, so a jump back needs nothing either.
  await until(() => server.open === 0);
  assert.ok(a.kept.bytes >= 12 * MB && a.kept.bytes < 15 * MB, `${a.kept.bytes / MB} MB ahead`);
  const asked = server.asked.length;
  await far.close();
  const back = await plays(a, 13 * MB);
  await back.read(MB);
  assert.equal(server.asked.slice(asked).some((x) => x < 24 * MB), false, `${server.asked}`);
  // After that the memory is for one place again.
  t.mock.method(Date, 'now', () => performance.timeOrigin + performance.now() + 60_000);
  await back.read(MB);
  await until(() => server.open === 0);
  assert.ok(a.kept.bytes >= 22 * MB, `${a.kept.bytes / MB} MB ahead`);
});

test('it never takes more memory than it may, however much is played', async () => {
  const server = new Server(500 * MB);
  const a = make(server);
  const p = await plays(a);
  const taken = () => (a as unknown as { film: { blocks: Map<number, unknown> } }).film.blocks.size;
  for (let i = 0; i < 12; i++) {
    await p.read(10 * MB);
    const other = await plays(a, (490 - i * 20) * MB);
    await other.read(3 * MB);
    void other.close();
    assert.ok(taken() <= 48, `${taken()} MB`);
  }
  await until(() => server.open === 0);
  assert.ok(taken() <= 48, `${taken()} MB`);
  assert.ok(server.sent < 700 * MB, `${server.sent / MB} MB sent`);
});

test('what the player opens a file with stays, for the next time', async () => {
  const server = new Server(300 * MB);
  const a = make(server);
  await (await plays(a)).read(100_000);
  const index = await plays(a, 299 * MB);
  assert.equal(await index.read(Infinity), false);
  const p = await plays(a, 100 * MB);
  for (let i = 0; i < 60; i++) await p.read(MB);
  await until(() => server.open === 0);
  const asked = server.asked.length;
  await p.close();
  // The same file for another session, as after a change of quality and back.
  await (await plays(a, 0, 0, '2')).read(100_000);
  await (await plays(a, 299 * MB, 0, '2')).read(MB);
  assert.equal(server.asked.slice(asked).some((x) => x === 0 || x === 299 * MB), false, `${server.asked.slice(asked)}`);
});

test('two places read by turns don’t have it run from one to the other all the time', async () => {
  const server = new Server(400 * MB);
  const a = make(server, 64 * MB);
  const [picture, sound] = [await plays(a, 10 * MB), await plays(a, 300 * MB)];
  for (let i = 0; i < 40; i++) {
    await picture.read(300_000);
    await settle(3);
    await sound.read(300_000);
    await settle(3);
  }
  assert.ok(server.asked.length < 30, `${server.asked.length} requests for 80 turns`);
});

const looksAt = async (a: ReadAhead, from: number, bits = 0, session = '1') => new Player(await a.serve(URL_ + session, bits, `bytes=${from}-${from + 99}`, true), from);

test('two that wait for different places take turns, and don’t start the server’s answer over with every piece', async () => {
  const server = new Server(200 * MB);
  const a = make(server, 64 * MB);
  const [p, q] = [await plays(a, 0), await plays(a, 100 * MB)];
  await Promise.all([p.read(6 * MB), q.read(6 * MB)]);
  assert.ok(server.asked.length <= 14, `${server.asked.length} requests`);
});

test('what the player waits for comes before what’s only made ready', async () => {
  const server = new Server(200 * MB);
  const a = make(server, 64 * MB);
  // The pointer rests on Play: the place it goes on from is made ready.
  const soon = await early(a, 100 * MB);
  await soon.read(MB);
  const ready = soon.read(20 * MB);
  // And then it's pressed.
  const p = await plays(a, 0);
  await p.read(5 * MB);
  assert.ok(soon.got < 4 * MB, `${soon.got / MB} MB came first`);
  assert.ok(server.asked.length <= 6, `${server.asked.length} requests: ${server.asked}`);
  await ready;
});

test('one that isn’t playing yet: the start of it is made ready, and is there when it plays', async () => {
  const server = new Server(200 * MB);
  const a = make(server);
  for (const from of [0, 199 * MB, 90 * MB]) await (await looksAt(a, from, 8_000_000)).read(100);
  await until(() => server.open === 0);
  assert.deepEqual(server.asked, [0, 199 * MB, 90 * MB]);
  assert.ok(server.sent < 16 * MB, `${server.sent / MB} MB for that`);
  assert.equal(a.kept.bytes, 0, 'nothing plays');

  // With the server gone it still begins.
  server.held = true;
  for (const [from, length] of [[0, 100_000], [199 * MB, 100_000], [90 * MB, 4 * MB]] as const) {
    const p = await plays(a, from, 8_000_000, '2');
    await p.read(length);
    void p.close();
  }
  assert.ok(a.kept.bytes < 5 * MB, `${a.kept.bytes / MB} MB left`);
  server.goOn();
  // (Its share: the player was at three places.)
  await until(() => a.kept.bytes >= 8 * MB);
});

test('what plays goes on beside one that’s made ready, until that takes its place', async () => {
  const server = new Server(200 * MB);
  const a = make(server);
  const p = await plays(a);
  await p.read(MB);
  await until(() => server.open === 0);
  const next = URL_.replace('mediaSourceId=a', 'mediaSourceId=b');
  await a.serve(next, 8_000_000, 'bytes=0-99', true);
  await until(() => server.open === 0);
  assert.ok(a.kept.bytes > 20 * MB, 'nothing of it was let go');
  await p.read(5 * MB);
  // Another look asks for nothing.
  const { asked } = server;
  const n = asked.length;
  await a.serve(next, 8_000_000, 'bytes=0-99', true);
  await settle();
  assert.equal(asked.length, n);
  await (await a.serve(next, 8_000_000, 'bytes=0-')).body!.getReader().read();
  await until(() => a.kept.bytes > 20 * MB);
  assert.deepEqual(asked.slice(n).filter((from) => from < MB), [], 'its start was here');
});

test('another file takes the place of the one before', async () => {
  const server = new Server(100 * MB);
  const a = make(server);
  const p = await plays(a);
  await p.read(MB);
  const other = new Player(await a.serve('http://nas/Videos/b/stream?static=true&mediaSourceId=b', 0, 'bytes=0-'), 0);
  await other.read(MB);
  assert.equal(server.open <= 1, true);
  assert.equal(await p.read(Infinity), false);
});

test('closing the player ends the request and frees the memory', async () => {
  const server = new Server(100 * MB);
  const a = make(server);
  const p = await plays(a);
  await p.read(MB);
  a.close();
  await settle();
  assert.equal(server.open, 0);
  assert.equal(a.kept.bytes, 0);
  const sent = server.sent;
  await settle();
  assert.equal(server.sent, sent);
  assert.equal(await p.read(Infinity), false);
});

test('a server that can’t send parts has its file passed on as it comes', async () => {
  const server = new Server(100);
  server.status = 200;
  const res = await make(server).serve(URL_, 0, 'bytes=0-');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(await res.text(), 'whole');
});

test('a server that says no is passed on too, and asked again when the player opens the file again', async () => {
  const server = new Server(10 * MB);
  server.status = 404;
  const a = make(server);
  assert.equal((await a.serve(URL_, 0, 'bytes=0-')).status, 404);
  server.status = 206;
  assert.equal(await (await plays(a)).read(MB), true);
  // No server at all: the player hears of it.
  a.close();
  server.gone = true;
  await assert.rejects(a.serve(URL_, 0, 'bytes=0-'));
});

test('a file that has changed meanwhile isn’t joined to the one before', async () => {
  const server = new Server(60 * MB);
  const a = make(server);
  const p = await plays(a);
  await p.read(MB);
  await until(() => server.open === 0);
  server.stamp = 'Tue, 02 Jan 2024 00:00:00 GMT';
  assert.equal(a.kept.over, false);
  // What was here plays, and then the player is left waiting: it's told by `over`.
  void p.read(50 * MB);
  await until(() => a.kept.over && a.kept.bytes === 0);
  assert.ok(p.got >= 24 * MB, `${p.got / MB} MB`);
  assert.equal((await a.serve(URL_, 0, `bytes=${30 * MB}-`)).status, 410);
  // Opened again it's the new one.
  assert.equal(await (await plays(a)).read(MB), true);
});

test('a request past the end is told so', async () => {
  const a = make(new Server(10 * MB));
  await (await plays(a)).read(1);
  const res = await a.serve(URL_, 0, `bytes=${10 * MB}-`);
  assert.equal(res.status, 416);
  assert.equal(res.headers.get('content-range'), `bytes */${10 * MB}`);
});

// ---------------------------------------------------------------- fonts attached to a film

/** The start of a film with so many bytes of fonts before its video, where they are, and where the video begins. */
function withFonts(fonts: number, more: number[] = []) {
  const before = [...HEAD, ...segment, ...el(0x1549a966, num(0x2ad7b1, 1_000_000)), ...more];
  const from = before.length;
  return { start: Uint8Array.from([...before, ...[0x19, 0x41, 0xa4, 0x69], ...long(fonts)]), from, to: from + 12 + fonts };
}
const long = (n: number) => [1, ...[6, 5, 4, 3, 2, 1, 0].map((i) => Math.floor(n / 256 ** i) % 256)];
/** One whose length wasn't known. */
const segment = flat([[0x18, 0x53, 0x80, 0x67], [1, 255, 255, 255, 255, 255, 255, 255]]);

/** What the player gets of a film from its beginning. */
async function begins(a: ReadAhead, bytes: number, soon = false) {
  const body = (await a.serve(URL_, 8_000_000, 'bytes=0-', soon)).body!.getReader();
  const all = new Uint8Array(bytes);
  for (let n = 0; n < bytes; ) {
    const { value } = await body.read();
    all.set(value!.subarray(0, bytes - n), n);
    n += value!.length;
  }
  void body.cancel();
  return all;
}
/** It's the file, but for its fonts: they're an empty element that takes as much. */
function isWithout(got: Uint8Array, server: Server, { from, to }: { from: number; to: number }) {
  const n = to - from - 9;
  assert.deepEqual([...got.subarray(from, from + 9)], [0xec, ...long(n)]);
  assert.ok(got.subarray(from + 9, to).every((b) => b === 0), 'nothing in it');
  for (let i = 0; i < got.length; i++) if ((i < from || i >= to) && got[i] !== (server.start[i] ?? at(i))) assert.fail(`byte ${i} isn’t the file’s`);
}

test('fonts attached to a film are never fetched: the player gets an empty part for them', async () => {
  const film = withFonts(23 * MB);
  const server = new Server(90 * MB);
  server.start = film.start;
  isWithout(await begins(make(server), film.to + 3 * MB), server, film);
  assert.deepEqual(server.asked, [0, film.to]);
  await until(() => server.open === 0);
  assert.ok(server.sent < 32 * MB, `${server.sent / MB} MB sent`);
});

test('they’re noticed wherever their head is cut in two', async () => {
  const film = withFonts(2 * MB);
  for (let by = 1; by <= 12; by++) {
    const server = new Server(8 * MB);
    server.start = film.start;
    server.piece = film.from + by;
    const a = new ReadAhead(server.ask, 24 * MB);
    isWithout(await begins(a, film.to + 1000), server, film);
    a.close();
  }
});

test('a film that’s made ready has its video ready, not its fonts', async () => {
  const film = withFonts(40 * MB);
  const server = new Server(200 * MB);
  server.start = film.start;
  const a = make(server);
  // Its start, its index and its first key frame, as the page reads them.
  for (const from of [0, 199 * MB, film.to]) await (await a.serve(URL_, 8_000_000, `bytes=${from}-${from + 99}`, true)).arrayBuffer();
  await until(() => server.open === 0);
  assert.deepEqual(server.asked.filter((from) => from > 0 && from < film.to), []);
  assert.ok(server.sent < 14 * MB, `${server.sent / MB} MB for that`);
  server.held = true;
  isWithout(await begins(a, film.to + 2 * MB), server, film);
  server.goOn();
});

test('what’s left out takes no memory, and nothing is fetched twice for it', async () => {
  const film = withFonts(60 * MB);
  const server = new Server(300 * MB);
  server.start = film.start;
  const a = make(server);
  await begins(a, film.to + 1);
  await until(() => server.open === 0);
  assert.ok(a.kept.bytes >= 24 * MB && a.kept.bytes < 27 * MB, `${a.kept.bytes / MB} MB ahead`);
  const p = await plays(a, film.to);
  for (let i = 0; i < 60; i++) await p.read(MB);
  await until(() => server.open === 0);
  assert.ok(server.sent < 95 * MB, `${server.sent / MB} MB for 60`);
  // Back at the start there's nothing between it and the video.
  const { length } = server.asked;
  isWithout(await begins(a, film.to + 1), server, film);
  assert.ok(server.asked.length <= length + 1, `${server.asked.slice(length)}`);
});

test('a few come along, and a film without any is as it is', async () => {
  for (const film of [withFonts(200_000), { start: Uint8Array.from([...HEAD, ...segment, 0x1f, 0x43, 0xb6, 0x75, ...long(90 * MB)]) }, { start: Uint8Array.from([...HEAD, 0, 0, 0]) }]) {
    const server = new Server(6 * MB);
    server.start = film.start;
    const got = await begins(make(server), server.size);
    assert.ok(got.every((b, i) => b === (server.start[i] ?? at(i))));
    assert.deepEqual(server.asked, [0]);
    ahead!.close();
  }
});

test('one that ends before it says so is given out to its end', { timeout: 5000 }, async () => {
  const start = Uint8Array.from([...HEAD, ...segment, 0x19, 0x41]);
  const server = new Server(start.length);
  server.start = start;
  assert.deepEqual(await begins(make(server), server.size), start);
});
