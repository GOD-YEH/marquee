#!/usr/bin/env node
// Stands in for mpv in the tests of the Windows player (tests/playback.test.ts): takes the same
// arguments, speaks the same JSON pipe, and plays a video that it really streams. Its videos are
// 1000 bytes a second, so how far it can play is what has arrived. The device id in a video's address
// says how it's to behave: "50x300x30" plays 50 seconds of video in one, takes 300 ms to end when told
// to, after its pipe has closed, and shows 30 frames in a hundred too late until it's drawn as lightly
// as possible. "50x300x30x1" has no sound to keep up with, so it plays that much slower instead, and
// "50x300x30x0x200" takes 200 ms to change to another track. A
// playlist (.m3u8) is a video that the server converts: it has one sound track, and the "bitrate" in its
// address, where a file has 8.2 Mbps.
import http from 'node:http';
import net from 'node:net';

const BYTES = 1000;
let speed = 1;
let quitMs = 0;
let late = 0;
let silent = 0;
let slow = 0;
let dropped = 0;
const all = (name) => process.argv.filter((a) => a.startsWith(`--${name}=`)).map((a) => a.slice(name.length + 3));
const arg = (name) => all(name)[0];

const options = { pause: false, volume: Number(arg('volume') ?? 100), mute: arg('mute') === 'yes', fullscreen: process.argv.includes('--fs'), aid: 1, sid: 1, 'http-header-fields': [], profile: arg('profile'), 'glsl-shaders': all('glsl-shaders-append') };
let entry = 0;
/** What has come in lately, for "cache-speed": when, and how many bytes. */
let came = [];
/** The open file: `from`..`to` is what's here of it, in seconds. */
let file;
let idle = true;
let quitting = false;
let sock;

const say = (msg) => sock?.write(JSON.stringify(msg) + '\n');
const converted = () => /\.m3u8\?/.test(file.url);
const tracks = () =>
  (converted() ? [{ id: 1, type: 'video', selected: true }, { id: 1, type: 'audio', codec: 'aac' }, ...file.added] : [
    { id: 1, type: 'video', selected: true },
    { id: 1, type: 'audio', lang: 'eng', codec: 'aac' },
    { id: 2, type: 'audio', lang: 'fre', codec: 'ac3' },
    { id: 1, type: 'sub', lang: 'eng', codec: 'subrip' },
    { id: 2, type: 'sub', lang: 'ger', codec: 'ass' },
    { id: 3, type: 'sub', lang: 'fre', codec: 'hdmv_pgs_subtitle' },
    ...file.added,
  ]).map((t) => (t.type === 'video' ? t : { ...t, selected: options[t.type === 'sub' ? 'sid' : 'aid'] === t.id }));

/** Every property that can be asked for. Undefined: unavailable, as without a file. */
function prop(name) {
  if (name === 'idle-active') return idle;
  if (name === 'current-vo') return 'gpu-next';
  if (name === 'osd-dimensions') return { w: 1920, h: 1080, ml: 0, mr: 0, mt: 140, mb: 140 };
  if (name === 'display-fps') return 60;
  if (name in options) return options[name];
  if (!file?.open) return undefined;
  if (name === 'video-params') return { w: 1920, h: 1080, gamma: 'pq' };
  if (name === 'container-fps') return 23.976024;
  if (name === 'hwdec-current') return 'd3d11va';
  if (name === 'frame-drop-count') return Math.round(dropped * 100) / 100;
  if (name === 'decoder-frame-drop-count') return 0;
  if (name === 'time-pos') return Math.round(file.at * 100) / 100;
  if (name === 'duration') return file.duration;
  if (name === 'demuxer-cache-time') return Math.round(file.to * 100) / 100;
  if (name === 'seeking') return file.seeking;
  if (name === 'paused-for-cache') return file.starved;
  if (name === 'eof-reached') return file.eof;
  if (name === 'track-list') return tracks();
  // In bytes for each second of the video, however fast it plays here.
  if (name === 'cache-speed') {
    const second = 1000 / speed;
    came = came.filter((c) => c.at > performance.now() - second);
    return Math.round((came.reduce((sum, c) => sum + c.bytes, 0) / BYTES) * (Number(/[?&]bitrate=(\d+)/.exec(file.url)?.[1] ?? 8_200_000) / 8));
  }
  if (name === 'demuxer-cache-state') return { 'seekable-ranges': [{ start: file.from, end: file.to }] };
  if (name === 'chapter-list') return [];
  return undefined;
}

const observed = [];
function tell(o) {
  const now = JSON.stringify(prop(o.name));
  if (o.said && now === o.last) return;
  o.said = true;
  o.last = now;
  say({ event: 'property-change', id: o.id, name: o.name, ...(now !== undefined && { data: JSON.parse(now) }) });
}
const tellAll = () => observed.forEach(tell);
const event = (name, more = {}) => {
  say({ event: name, ...more });
  tellAll();
};

/** What it says of who's asking. */
const headers = () => Object.fromEntries(options['http-header-fields'].map((h) => [h.slice(0, h.indexOf(':')), h.slice(h.indexOf(':') + 1).trim()]));

/** Streams the file from `from` seconds on. */
function fetchFrom(f, from) {
  f.req?.destroy();
  Object.assign(f, { from, to: from, done: false });
  const req = (f.req = http.get(f.url, { headers: { ...headers(), Range: `bytes=${Math.round(from * BYTES)}-` } }));
  const over = () => f.req === req && (f.done = true);
  return new Promise((resolve, reject) => {
    req.on('response', (res) => {
      if (res.statusCode >= 400) return reject(new Error(`HTTP ${res.statusCode}`));
      const total = /\/(\d+)$/.exec(res.headers['content-range'] || '')?.[1] ?? res.headers['content-length'];
      f.duration = Number(total) / BYTES;
      res.on('data', (d) => {
        if (f.req !== req) return;
        f.to += d.length / BYTES;
        came.push({ at: performance.now(), bytes: d.length });
      });
      res.on('error', over);
      res.on('close', over);
      resolve();
    });
    req.on('error', (e) => (over(), reject(e)));
  });
}

function close(reason, error) {
  const f = file;
  if (!f) return;
  file = undefined;
  f.req?.destroy();
  event('end-file', { reason, playlist_entry_id: f.id, ...(error && { file_error: error }) });
}

async function load({ url, options: o = {} }, id) {
  [speed, quitMs, late, silent, slow] = (/deviceId=(\d+)x(\d+)x(\d+)x(\d)(?:x(\d+))?/.exec(url) ?? [0, speed, quitMs, late, silent, slow]).slice(1).map((n) => Number(n ?? 0));
  close('stop');
  idle = false;
  const f = (file = { id, url, open: false, added: [], at: 0, from: 0, to: 0, duration: 0, seeking: false, starved: false, eof: false });
  Object.assign(options, { aid: 1, sid: 1 });
  event('start-file', { playlist_entry_id: id });
  try {
    await fetchFrom(f, Number(o.start || 0));
  } catch {
    if (file !== f) return;
    close('error', 'loading failed');
    idle = true;
    return event('idle');
  }
  if (file !== f) return;
  f.at = f.from;
  f.open = true;
  event('file-loaded');
  setTimeout(() => file === f && event('playback-restart'), 10);
}

function seek(f, to) {
  f.at = Math.max(0, f.duration ? Math.min(to, f.duration) : to);
  Object.assign(f, { seeking: true, eof: false, starved: false });
  event('seek');
  if (f.at < f.from || f.at > f.to) fetchFrom(f, f.at).catch(() => undefined);
  setTimeout(() => {
    if (file !== f) return;
    f.seeking = false;
    event('playback-restart');
  }, 10);
}

const TICK = 10;
let ticked = performance.now();
setInterval(() => {
  const f = file;
  const passed = (performance.now() - ticked) / 1000;
  ticked += passed * 1000;
  if (f?.open && !f.seeking && !f.eof) {
    if (f.starved && (f.to > f.at + 1 || f.done)) f.starved = false;
    if (!options.pause && !f.starved) {
      const share = options.profile === 'marquee-lightest' ? 0 : late / 100;
      f.at = Math.min(f.to, f.at + passed * speed * (silent ? 1 - share : 1));
      if (!silent) dropped += passed * 24 * share;
      if (f.at >= f.to) f.done ? (f.eof = true) : (f.starved = true);
    }
  }
  tellAll();
}, TICK);

function run(command) {
  const [name, ...a] = Array.isArray(command) ? command : [command.name, command];
  const f = file;
  switch (name) {
    case 'get_property': {
      const v = prop(a[0]);
      if (v === undefined) throw new Error('property unavailable');
      return v;
    }
    case 'set_property': {
      const set = () => {
        options[a[0]] = a[1] === 'no' && a[0] !== 'sid' ? false : a[1];
        tellAll();
      };
      if (slow && (a[0] === 'sid' || a[0] === 'aid')) return new Promise((done) => setTimeout(() => (set(), done()), slow));
      options[a[0]] = a[1] === 'no' && a[0] !== 'sid' ? false : a[1];
      return void setTimeout(tellAll);
    }
    case 'observe_property': {
      const o = { id: a[0], name: a[1] };
      observed.push(o);
      return void setTimeout(() => tell(o));
    }
    case 'loadfile': {
      const id = ++entry;
      setTimeout(() => load(a[0], id));
      return { playlist_entry_id: id };
    }
    case 'apply-profile':
      options.profile = a[0];
      return;
    case 'cycle':
      options[a[0]] = !options[a[0]];
      return void setTimeout(tellAll);
    case 'add':
      options[a[0]] += a[1];
      return void setTimeout(tellAll);
    case 'seek':
      if (!f?.open) throw new Error('error running command');
      return void setTimeout(() => file === f && seek(f, String(a[1]).startsWith('relative') ? f.at + a[0] : a[0]));
    case 'drop-buffers':
      if (f) Object.assign(f, { from: -1, to: -1 });
      return;
    case 'sub-add':
      return new Promise((done, fail) => {
        const add = (res) => {
          res.resume();
          if (res.statusCode >= 400) return fail(new Error('error running command'));
          f?.added.push({ id: 1 + tracks().filter((t) => t.type === 'sub').length, type: 'sub', title: a[2], lang: a[3], external: true, 'external-filename': a[0] });
          setTimeout(tellAll);
          done();
        };
        http.get(a[0], { headers: headers() }, add).on('error', fail);
      });
    case 'stop': // what the Stop key of a keyboard does
      return void setTimeout(() => {
        close('stop');
        idle = true;
        event('idle');
      });
    case 'quit':
      quitting = true;
      setTimeout(() => sock.end());
      return void setTimeout(() => process.exit(0), quitMs + 5);
  }
}

/** One command after the other, except for those that go beside them. */
const waiting = [];
let busy = false;
function next() {
  while (!busy && waiting.length) {
    const { command, request_id, async: aside } = waiting.shift();
    const reply = (error, data) => say({ request_id, error, data });
    let answer;
    try {
      answer = run(command);
    } catch (e) {
      reply(e.message);
      continue;
    }
    if (!(answer instanceof Promise)) {
      reply('success', answer);
      continue;
    }
    busy = !aside;
    const over = () => aside || ((busy = false), next());
    answer.then(() => reply('success'), (e) => reply(e.message)).then(over);
  }
}

net
  .createServer((s) => {
    sock = s;
    let buf = '';
    s.setEncoding('utf8');
    s.on('data', (d) => {
      buf += d;
      for (let nl; (nl = buf.indexOf('\n')) >= 0; buf = buf.slice(nl + 1)) {
        waiting.push(JSON.parse(buf.slice(0, nl)));
      }
      next();
    });
    s.on('error', () => undefined);
    s.on('close', () => quitting || process.exit(0)); // the test has gone
  })
  .listen(arg('input-ipc-server'));
