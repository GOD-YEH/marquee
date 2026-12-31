// Runs the real Android app on a TV against the fake server, and checks what a person on the couch would see and get. It
// presses a remote's keys and nothing else, but for the letters of a password and a search. After every step the app has
// to be running, without a crash, and something has to have the focus: without that a remote is lost.
//
// GitHub runs it on Android TV and on Google TV (.github/workflows/tv.yml). For an emulator that's running already, with
// a debug build in android/app/build:
//
//   node tests/tv/check.mjs                 all of it
//   node tests/tv/check.mjs video search    some of it
//
// It clears Marquee's data on that device. Pictures of the screen, the report and the device's log end up in check-tv/.
import { execFileSync, spawn } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { begin, finish, ok, OUT, ROOT, running, say, sleep, startServer, stopAll, told, until } from '../support/run.mjs';

const APP = 'io.github.godyeh.marquee';
const APK = path.join(ROOT, 'android/app/build/outputs/apk/debug/app-debug.apk');
const SERVER = 'http://127.0.0.1:8097';
/** The fake server's own sign-in, for the phone that lets the TV in. */
const TOKEN = 'mock-token-0123456789';
/** An emulator draws without a graphics card, so what's quick on a TV may take a few seconds there. */
const WAIT = 20_000;

// ---------------------------------------------------------------- the TV

const run = (args, encoding = 'utf8') => execFileSync('adb', args, { encoding, timeout: 60_000, maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] });
/** Asks adb for something; once more when it had lost the TV for a moment, as it does now and then. */
const adb = (...args) => {
  try {
    return run(args);
  } catch (e) {
    if (!/device offline|no devices/.test(e.stderr)) throw e;
    say('     (adb lost the TV)');
    run(['reconnect', 'offline']);
    run(['wait-for-device']);
    return run(args);
  }
};
/** What a command on the TV says. One that finds nothing says nothing. */
const shell = (command) => {
  try {
    return adb('shell', command).trim();
  } catch (e) {
    return String(e.stdout ?? '').trim();
  }
};

/** What the keys of a remote are to Linux. */
const KEYS = { Up: 103, Down: 108, Left: 105, Right: 106, OK: 353, Back: 158 };
let remote;
/**
 * Connects a remote of our own: to Android it's a real one, over Bluetooth. (What `input keyevent` presses comes from no
 * device at all, and Compose doesn't let the arrows of such a one out of a text field.)
 */
async function connectRemote() {
  remote = spawn('adb', ['shell', 'uinput', '-'], { stdio: ['pipe', fs.openSync(path.join(OUT, 'remote.log'), 'a'), fs.openSync(path.join(OUT, 'remote.log'), 'a')] });
  running.push(remote);
  // 100 and 101 say which kinds of events it has, and which keys.
  const configuration = [{ type: 100, data: [1] }, { type: 101, data: Object.values(KEYS) }];
  tell({ command: 'register', name: 'Check Remote', vid: 0x18d1, pid: 0x9450, bus: 'bluetooth', configuration });
  if (!(await until(() => shell('dumpsys input').includes('Check Remote'), 10_000, 500))) throw new Error('The TV doesn’t know the remote.');
  await sleep(1000);
}
const tell = (what) => remote.stdin.write(`${JSON.stringify({ id: 1, ...what })}\n`);
/** Presses the remote's keys one after the other, by the names above. */
async function press(...names) {
  for (const n of names) {
    tell({ command: 'inject', events: [1, KEYS[n], 1, 0, 0, 0] });
    await sleep(60);
    tell({ command: 'inject', events: [1, KEYS[n], 0, 0, 0, 0] });
    await sleep(200);
  }
}
/** Types letters, as if on the TV's keyboard, and its Enter or Search. */
const type = (word) => adb('shell', `input keyevent ${[...word.toUpperCase()].map((c) => `KEYCODE_${c}`).join(' ')}`);
const enter = () => adb('shell', 'input keyevent KEYCODE_ENTER');

const plain = (s) => s.replace(/&(?:#(\d+)|(\w+));/g, (_, n, name) => (n ? String.fromCodePoint(n) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name] ?? ''))).replace(/\s+/g, ' ').trim();
/** What's on the screen, as a screen reader would be told: everything with words, and what has the focus. */
function look() {
  const xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty');
  if (!xml.includes('<hierarchy')) throw new Error(`Android doesn’t say what’s on the screen: ${xml.trim()}`);
  const all = [];
  const inside = [];
  for (const [, end, said, alone] of xml.matchAll(/<(\/?)node\b([^>]*?)(\/?)>/g)) {
    if (end) {
      inside.pop();
      continue;
    }
    const is = (name) => plain(new RegExp(` ${name}="([^"]*)"`).exec(said)?.[1] ?? '');
    const [left, top, right, bottom] = is('bounds').match(/-?\d+/g).map(Number);
    const node = { own: is('content-desc') || is('text'), app: is('package'), focused: is('focused') === 'true', left, top, right, bottom, parts: [] };
    inside.at(-1)?.parts.push(node);
    all.push(node);
    if (!alone) inside.push(node);
  }
  const name = (n) => n.own || (n.parts.map(name).find(Boolean) ?? '');
  const nodes = all.map((n) => ({ ...n, name: name(n) }));
  // The alphabet says where it is instead of saying that it has the focus, and only while it has it.
  const focus = nodes.findLast((n) => n.focused) ?? nodes.find((n) => /^Go to .$/.test(n.own));
  const words = [...new Set(nodes.map((n) => n.own).filter(Boolean))];
  // At the top of a TV's Home the rows lie over the picks, and Compose leaves out what's under something else. So nobody
  // hears of the picks there; only that something of Marquee's has the focus, and nothing in the rows or the header.
  const picks = !focus && words.includes('Continue Watching') && words.includes('Settings') && holdsFocus();
  return { app: nodes.at(-1)?.app, nodes, focus, picks, on: picks ? 'Home’s picks' : (focus?.name ?? ''), words, has: (what) => words.some((w) => (what instanceof RegExp ? what.test(w) : w === what)) };
}
/** Whether anything in Marquee's window has the focus, whatever it is. */
const holdsFocus = () => /ComposeView\{\w+ \S+ .F/.test(shell('dumpsys activity top'));
const inWords = (page) => {
  if (!page) return 'nothing that Android could read';
  const { focus, on, words, app } = page;
  const where = page.picks ? 'the focus is on one of Home’s picks' : !focus ? 'nothing has the focus' : `the focus is on ${on ? `“${on}”` : `something without a name, ${focus.right - focus.left} × ${focus.bottom - focus.top}`}`;
  return `${app === APP ? '' : `${app} is in front, `}${where}, and the screen says ${words.length ? words.slice(0, 30).map((w) => `“${w.slice(0, 60)}”`).join(', ') : 'nothing'}`;
};

let pictures = 0;
/** A picture of the whole screen, as it is now. */
function screen(name) {
  try {
    const png = run(['exec-out', 'screencap', '-p'], 'buffer');
    fs.writeFileSync(path.join(OUT, `${String(++pictures).padStart(2, '0')}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`), png);
  } catch (e) {
    say(`     (no picture of ${name}: ${String(e.stderr || e.message).trim()})`);
  }
}

/**
 * Answers a TV that looks for a server, in the fake server's place. That one answers from 127.0.0.1, and the emulator's
 * network hands such an answer on as it is, unless it's quick enough; Android then drops it, since nobody else can be
 * 127.0.0.1. So this answers from the computer's own address, as a server at home does.
 */
async function answerSearches() {
  const own = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address;
  const [ears, mouth] = [dgram.createSocket('udp4'), dgram.createSocket('udp4')];
  await new Promise((r) => mouth.bind(0, own, r));
  await new Promise((r) => ears.bind(7359, '127.0.0.1', r));
  ears.on('message', (m, from) => /who is jellyfinserver/i.test(m) && mouth.send(JSON.stringify({ Address: SERVER, Id: 'mock-server', Name: 'Mock Jellyfin' }), from.port, from.address));
}

// ---------------------------------------------------------------- the app

let pid = '';
/** Which of the app's crashes in the log have been told already. */
let crashes = 0;
/** Everything that's wrong with the app itself, whatever page it's on. */
function wrong(page) {
  const faults = [];
  const now = shell(`pidof ${APP}`);
  if (!now) faults.push('Marquee isn’t running');
  else if (now !== pid) faults.push('Marquee was started again by itself');
  const log = fs.readFileSync(path.join(OUT, 'device.log'), 'utf8');
  const all = [...log.matchAll(new RegExp(`Process: ${APP.replaceAll('.', '\\.')}, PID.*\\n.*|ANR in ${APP.replaceAll('.', '\\.')}.*|>>> ${APP.replaceAll('.', '\\.')} <<<.*`, 'g'))].map(([m]) => m.replace(/\s+/g, ' '));
  if (all.length > crashes) faults.push(`the log has a crash: ${all.slice(crashes).join(' | ')}`);
  crashes = all.length;
  if (!inFront().includes(`${APP}/`)) faults.push(`something else is in front: ${inFront() || 'nothing'}`);
  if (!page?.focus && !page?.picks) faults.push('nothing has the focus');
  return faults;
}
const inFront = () => /topResumedActivity=.*? (\S+\/\S+)/.exec(shell('dumpsys activity activities'))?.[1] ?? '';
const inPlayer = () => inFront().includes('PlayerActivity');
/** Whether the TV's keyboard is up. */
const typing = () => shell('dumpsys input_method').includes('mInputShown=true');
/** What Android hears of the video: PLAYING, PAUSED, or nothing once there's none. */
const video = () => {
  const said = shell('dumpsys media_session');
  const mine = said.slice(said.indexOf(`package=${APP}`));
  return said.includes(`package=${APP}`) ? (/state=PlaybackState \{state=(\w+)/.exec(mine)?.[1] ?? '') : '';
};

/** As the TV's launcher does it. */
async function start() {
  adb('shell', `am start -W -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER -n ${APP}/.MainActivity`);
  pid = (await until(() => shell(`pidof ${APP}`), WAIT)) ?? '';
}

/**
 * One step: does something, waits until the screen is as it should be, and looks after the app. `expected` says in words
 * what `right` asks of the page. What comes after a step that failed would only fail too, so that ends the part.
 */
async function step(what, act, expected, right, most = WAIT) {
  await act();
  let page;
  let last;
  const there = await until(async () => {
    try {
      page = look();
    } catch (e) {
      last = e.message.split('\n')[0];
      return false;
    }
    return right(page);
  }, most, 250);
  const faults = wrong(page);
  if (!there) faults.unshift(`expected ${expected}; there: ${inWords(page)}${page ? '' : ` (${last})`}`);
  screen(what);
  if (!ok(what, !faults.length, faults.length ? faults.join('; ') : page.on && `“${page.on}”`)) throw new Error('stop');
  return page;
}
/** Presses a key again and again, looking after each, until the screen is as it should be. */
const walk = (what, key, most, expected, right) =>
  step(what, async () => {
    for (let i = 0; i < most; i++) {
      await press(key);
      const page = await until(look, WAIT);
      if (page && right(page)) return;
    }
  }, `${expected} after pressing ${key} up to ${most} times`, right);

// ---------------------------------------------------------------- its pages

const ROWS = ['Continue Watching', 'Recently Added in Movies', 'Recently Added in Shows', 'Recently Added in Archive'];
/** The heading of the row that has the focus. */
const rowOf = (page) => page.nodes.filter((n) => ROWS.includes(n.own) && n.top < (page.focus?.top ?? 0)).sort((a, b) => b.top - a.top)[0]?.own;
const isCard = (page) => /, \S/.test(page.on);
/** Just signed in, before anything is known: the focus is on the picks, or on the first card if that was here sooner. */
const onHome = (page) => onPick(page) || rowOf(page) === ROWS[0];
const onPick = (page) => page.picks || (/^(Play|Resume)/.test(page.on) && page.has('More Info'));
const TITLE = 'The Quiet Orchard';
const onTitle = (page) => /^(Play|Resume)/.test(page.on) && !page.has('More Info') && page.has(TITLE);

/** Home, at its top, whatever came before. */
async function home() {
  if (inFront().includes(`${APP}/`)) shell(`am force-stop ${APP}`);
  await start();
  await step('Home opens', () => undefined, 'the focus on Play, on one of Home’s picks', onPick);
}
const toMovies = async () => {
  await walk('Down leads to the newest movies', 'Down', 3, 'a card in Recently Added in Movies', (p) => rowOf(p) === ROWS[1] && isCard(p));
  return walk(`Right leads to ${TITLE}`, 'Right', 3, `the focus on ${TITLE}`, (p) => p.on.startsWith(TITLE));
};
/** From Home's top to one of the places in its header. */
async function toHeader(place) {
  await walk('Up leads to the header', 'Up', 2, 'the focus on Home in the header', (p) => p.on === 'Home');
  await walk(`Right leads to ${place}`, 'Right', 9, `the focus on ${place}`, (p) => p.on === place);
}

const signingIn = async () => {
  await start();
  await step('It finds the server by itself', () => undefined, 'the focus on Mock Jellyfin', (p) => p.on.startsWith('Mock Jellyfin'), 40_000);
  // Only a TV goes on to a code from there: anything else asks who's watching.
  return step('OK on it brings a code', () => press('OK'), 'a code of six figures, and the focus on Use a Password', (p) => p.on === 'Use a Password' && p.has(/^Code( \d){6}$/));
};

const checks = {
  async explore() {
    await home();
    await toHeader('Search');
    await press('OK');
    await sleep(3000);
    const now = (what) => { try { say(`${what}: keyboard ${typing()} · ${inWords(look())}`); } catch (e) { say(`${what}: ${e.message}`); } screen(what); };
    now('search');
    type('lantern');
    await sleep(2000);
    now('typed');
    for (const k of ['Enter', 'Down', 'Down', 'Back', 'Down', 'Down']) { await (k === 'Enter' ? enter() : press(k)); await sleep(2000); now(k); }
  },
  async 'a code'() {
    shell(`pm clear ${APP}`);
    const page = await signingIn();
    const code = page.words.find((w) => /^Code( \d){6}$/.test(w)).replace(/\D/g, '');
    await step('A phone that approves the code signs the TV in', async () => {
      const said = await fetch(`${SERVER}/QuickConnect/Authorize?code=${code}`, { method: 'POST', headers: { Authorization: `MediaBrowser Token="${TOKEN}"` } });
      if (!said.ok) throw new Error(`The server doesn’t know the code ${code}: ${said.status}`);
    }, 'Home, with the focus on its picks or the first row', onHome);
  },

  async 'a password'() {
    shell(`pm clear ${APP}`);
    await signingIn();
    await step('Use a Password asks who’s watching', () => press('OK'), 'the focus on tester', (p) => p.on === 'tester');
    await step('OK on a person asks for the password', () => press('OK'), 'the focus on the password', (p) => p.on.startsWith('Password'));
    await step('The password signs in', () => (type('test'), enter()), 'Home, with the focus on its picks or the first row', onHome);
  },

  async rows() {
    await home();
    for (const row of ROWS) await step(`Down leads to ${row}`, () => press('Down'), `a card in ${row}`, (p) => rowOf(p) === row && isCard(p));
    let page = await step('Up leads back a row', () => press('Up'), `a card in ${ROWS[2]}`, (p) => rowOf(p) === ROWS[2] && isCard(p));
    page = await step('and another', () => press('Up'), `a card in ${ROWS[1]}`, (p) => rowOf(p) === ROWS[1] && isCard(p));
    const first = page.on;
    const second = await step('Right goes along the row', () => press('Right'), `another card than ${first} in ${ROWS[1]}`, (p) => rowOf(p) === ROWS[1] && isCard(p) && p.on !== first);
    await step('and on', () => press('Right'), `another card than ${second.on} in ${ROWS[1]}`, (p) => rowOf(p) === ROWS[1] && isCard(p) && ![first, second.on].includes(p.on));
    await step('Left goes back', () => press('Left', 'Left'), `the focus on ${first}`, (p) => p.on === first);
    await step('Back leads up to the header', () => press('Back'), 'the focus on Home in the header', (p) => p.on === 'Home');
    await step('and Down from there to the picks', () => press('Down'), 'the focus on Play, on one of Home’s picks', onPick);
  },

  async title() {
    await home();
    const card = await toMovies();
    await step('OK opens it', () => press('OK'), `the page of ${TITLE}, with the focus on Play`, onTitle);
    await step('Back returns to its card', () => press('Back'), `the focus on ${card.on}, in ${ROWS[1]}`, (p) => p.on === card.on && rowOf(p) === ROWS[1]);
  },

  async video() {
    await home();
    await toMovies();
    await step('OK opens it', () => press('OK'), `the page of ${TITLE}, with the focus on Play`, onTitle);
    const before = told(/./).length;
    /** Where the app last told the server it was, in seconds. */
    const heard = (kind) => Number(/pos=([\d.]+)/.exec(told(/./).slice(before).findLast((l) => kind.test(l)))?.[1] ?? NaN);
    const plays = () => inPlayer() && video() === 'PLAYING';
    await step('Play plays it', () => press('OK'), 'the player, playing', plays);
    await sleep(3000);
    await step('OK pauses', () => press('OK'), 'the player, paused', () => inPlayer() && video() === 'PAUSED');
    const paused = await until(() => heard(/paused=true/), 5000);
    ok('the video had moved on by then', paused > 1, `${paused} s`);
    await step('Down leads to the controls', () => press('Down'), 'the focus on Play', (p) => p.on.startsWith('Play'));
    await step('OK on Play plays on', () => press('OK'), 'the player, playing', plays);
    await sleep(3000);
    // In one go: the controls leave by themselves after a few seconds.
    await step('Back leaves the controls first', async () => {
      await press('Down');
      await sleep(1000);
      await press('Back');
    }, 'the player, playing, without its controls', (p) => plays() && p.on === 'Video');
    await step('and then the video', () => press('Back'), `the page of ${TITLE}, with the focus on Play`, (p) => !inPlayer() && onTitle(p));
    const stopped = await until(() => heard(/Stopped/), 5000);
    ok('it had played on from there', stopped > paused + 1, `from ${paused} s to ${stopped} s`);
    ok('nothing plays any more', await until(() => video() !== 'PLAYING', 3000), video());
  },

  async alphabet() {
    await home();
    await toHeader('Archive');
    await step('OK opens the long library', () => press('OK'), '600 items, and the focus on the first', (p) => p.has('600 items') && p.on.startsWith('Amber Archive'));
    await walk('Right leads to the alphabet', 'Right', 14, 'the focus on the alphabet', (p) => p.on.startsWith('Go to '));
    await walk('Down goes through the letters', 'Down', 14, 'the alphabet at M', (p) => p.on === 'Go to M');
    await step('and the titles follow', () => undefined, 'titles with M', (p) => p.on === 'Go to M' && p.has(/^Midnight /));
    const at = await step('OK goes to the titles there', () => press('OK'), 'the focus on a title with M', (p) => p.on.startsWith('Midnight '));
    await step('and the arrows go on from there', () => press('Down'), `another title with M than ${at.on}`, (p) => p.on.startsWith('Midnight ') && p.on !== at.on);
  },

  async search() {
    await home();
    await toHeader('Search');
    await step('OK opens Search', () => press('OK'), 'the focus on the field', (p) => p.on.startsWith('Search your library'));
    await step('Letters find titles', () => type('lantern'), 'Paper Lanterns', (p) => p.has(/^Paper Lanterns, /));
    if (typing()) await step('Back puts the keyboard away', () => press('Back'), 'the focus on the field, without the keyboard', (p) => !typing() && p.on === 'lantern');
    await walk('Down leads to what was found', 'Down', 3, 'the focus on Paper Lanterns', (p) => p.on.startsWith('Paper Lanterns, '));
    await step('OK opens it', () => press('OK'), 'its page, with the focus on Play or Resume', (p) => /^(Play|Resume)/.test(p.on) && p.has('Paper Lanterns'));
    await step('Back returns to what was found', () => press('Back'), 'the focus on Paper Lanterns', (p) => p.on.startsWith('Paper Lanterns, '));
  },
};

// ---------------------------------------------------------------- running them

const only = process.argv.slice(2);
const names = only.length ? ['a password', ...only] : Object.keys(checks);
begin();
names.push('explore');
try {
  process.env.MOCK_BIG = '600';
  await answerSearches();
  await startServer();
  adb('reverse', 'tcp:8097', 'tcp:8097');
  adb('install', '-r', APK);
  shell(`pm clear ${APP}`);
  // Another app of the TV's that fails, on a machine this slow, isn't to stand in front of this one. Marquee's own are in the log.
  shell('settings put global hide_error_dialogs 1');
  adb('logcat', '-c');
  await connectRemote();
  running.push(spawn('adb', ['logcat', '-v', 'threadtime'], { stdio: ['ignore', fs.openSync(path.join(OUT, 'device.log'), 'a'), 'ignore'] }));
  say(`${shell('getprop ro.product.model')}, Android ${shell('getprop ro.build.version.release')}, ${shell('wm size')}, ${shell('wm density')}`);
  ok('it’s a TV by itself', shell('pm has-feature android.software.leanback') === 'true' && shell('settings get global marquee_tv') === 'null');
  for (const name of names) {
    say(`\n${name}`);
    const t = Date.now();
    try {
      await checks[name]();
    } catch (e) {
      // A step that failed has said so.
      if (e.message !== 'stop') {
        ok('it went to the end', false, e.stack);
        screen(`${name}-failed`);
      }
    }
    say(`     ${((Date.now() - t) / 1000).toFixed(1)} s`);
  }
} finally {
  await stopAll();
}
finish();
