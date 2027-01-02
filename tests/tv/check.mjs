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
/** Android TV's own home screen. Google TV's has nothing of any app on it before someone signs in with Google. */
const LAUNCHER = 'com.google.android.tvlauncher';
const APK = path.join(ROOT, 'android/app/build/outputs/apk/debug/app-debug.apk');
const SERVER = 'http://127.0.0.1:8097';
/** The fake server's own sign-in, for the phone that lets the TV in. */
const TOKEN = 'mock-token-0123456789';
/** An emulator draws without a graphics card, so what's quick on a TV may take a few seconds there. */
const WAIT = 20_000;

// ---------------------------------------------------------------- the TV

const run = (args, encoding = 'utf8', timeout = 60_000) => execFileSync('adb', args, { encoding, timeout, maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] });
/** The emulator itself has stopped. Nothing after that says anything. */
let stopped = false;
/** Asks adb for something; once more when it had lost the TV for a moment, as it does now and then. */
const adb = (...args) => {
  if (stopped) throw new Error('The emulator has stopped.');
  try {
    return run(args);
  } catch (e) {
    if (e.code === 'ETIMEDOUT' && !stopped) {
      try {
        run(['shell', 'echo'], 'utf8', 20_000);
      } catch {
        stopped = true;
      }
    }
    if (!/device offline|no devices/.test(e.stderr)) throw e;
    say('     (adb lost the TV)');
    try {
      run(['reconnect', 'offline']);
      run(['wait-for-device']);
    } catch {
      stopped = true;
      throw new Error('The emulator has stopped.');
    }
    return run(args);
  }
};
/** What a command on the TV says. One that finds nothing says nothing. */
const shell = (command) => {
  try {
    return adb('shell', command).trim();
  } catch (e) {
    if (stopped) throw e;
    return String(e.stdout ?? '').trim();
  }
};

/** What the keys of a remote are to Linux. */
const KEYS = { Up: 103, Down: 108, Left: 105, Right: 106, OK: 353, Back: 158, Home: 172 };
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
/** Holds one down, as for a menu. */
async function hold(name) {
  tell({ command: 'inject', events: [1, KEYS[name], 1, 0, 0, 0] });
  await sleep(1200);
  tell({ command: 'inject', events: [1, KEYS[name], 0, 0, 0, 0] });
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
 * Answers a TV that looks for a server, in the fake server's place. That one answers from 127.0.0.1, and most of
 * its answers never got to the TV: it seems the emulator's network hands them on as from there, which Android drops. So this answers from the computer's own address, as a server at home does.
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
/** Everything that's wrong with the app itself, whatever page it's on, and with the screen: [front] should be in front. */
function wrong(page, front) {
  const faults = [];
  const now = shell(`pidof ${APP}`);
  if (!now) faults.push('Marquee isn’t running');
  else if (now !== pid) faults.push('Marquee was started again by itself');
  const log = fs.readFileSync(path.join(OUT, 'device.log'), 'utf8');
  const all = [...log.matchAll(new RegExp(`Process: ${APP.replaceAll('.', '\\.')}, PID.*\\n.*|ANR in ${APP.replaceAll('.', '\\.')}.*|>>> ${APP.replaceAll('.', '\\.')} <<<.*`, 'g'))].map(([m]) => m.replace(/\s+/g, ' '));
  if (all.length > crashes) faults.push(`the log has a crash: ${all.slice(crashes).join(' | ')}`);
  crashes = all.length;
  if (!inFront().includes(`${front}/`)) faults.push(`something else is in front: ${inFront() || 'nothing'}`);
  if (!page?.focus && !page?.picks) faults.push('nothing has the focus');
  return faults;
}
const inFront = () => /topResumedActivity=.*? (\S+\/\S+)/.exec(shell('dumpsys activity activities'))?.[1] ?? '';
const inPlayer = () => inFront().includes('PlayerActivity');
/** Whether the TV's keyboard is up. */
const typing = () => shell('dumpsys input_method').includes('mInputShown=true');
/** Where it begins, from the top of the screen; without one, below that. */
const keyboardTop = () => Number(/type=ime frame=\[\d+,(\d+)\]\S* visibleFrame=\S+ visible=true/.exec(shell('dumpsys window'))?.[1] ?? Infinity);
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
async function step(what, act, expected, right, front = APP) {
  await act();
  let page;
  let last;
  const there = await until(async () => {
    try {
      page = look();
    } catch (e) {
      if (stopped) throw e;
      last = e.message.split('\n')[0];
      return false;
    }
    // On a slow machine something that opens may be there a moment before its focus is.
    return right(page) && !!(page.focus || page.picks);
  }, WAIT, 250);
  const faults = wrong(page, front);
  if (!there) faults.unshift(`expected ${expected}; there: ${inWords(page)}${page ? '' : ` (${last})`}`);
  screen(what);
  if (!ok(what, !faults.length, faults.length ? faults.join('; ') : page.on && `“${page.on}”`)) throw new Error('stop');
  return page;
}
/** Presses a key again and again, looking after each, until the screen is as it should be. */
const walk = (what, key, most, expected, right, front) =>
  step(what, async () => {
    for (let i = 0; i < most; i++) {
      await press(key);
      const page = await until(look, WAIT);
      if (page && right(page)) return;
    }
  }, `${expected} after pressing ${key} up to ${most} times`, right, front);

// ---------------------------------------------------------------- its pages

const ROWS = ['Continue Watching', 'Recently Added in Movies', 'Recently Added in Shows', 'Recently Added in Archive'];
/** The heading of the row that has the focus. */
const rowOf = (page) => page.nodes.filter((n) => [...ROWS, 'Watchlist'].includes(n.own) && n.top < (page.focus?.top ?? 0)).sort((a, b) => b.top - a.top)[0]?.own;
const isCard = (page) => /, \S/.test(page.on);
/** Just signed in, before anything is known: the focus is on the picks, or on the first card if that was here sooner. */
const onHome = (page) => onPick(page) || rowOf(page) === ROWS[0];
const onPick = (page) => page.picks || (/^(Play|Resume)/.test(page.on) && page.has('More Info'));
const TITLE = 'The Quiet Orchard';
/** Its menu begins with Play too, and has Open under it. */
const onTitle = (page) => /^(Play|Resume)/.test(page.on) && !page.has('More Info') && !page.has('Open') && page.has(TITLE);

/** Home, at its top, whatever came before. */
async function home() {
  if (inFront().includes(`${APP}/`)) {
    shell(`am force-stop ${APP}`);
    // The TV's home comes in its place. If that has to start first and Marquee is opened meanwhile, it can end up in front.
    await until(() => /\w\/\w/.test(inFront()) && !inFront().includes(`${APP}/`), WAIT, 250);
    await sleep(1000);
  }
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
  await step('It finds the server by itself', () => undefined, 'the focus on Mock Jellyfin', (p) => p.on.startsWith('Mock Jellyfin'));
  // Only a TV goes on to a code from there: anything else asks who's watching.
  return step('OK on it brings a code', () => press('OK'), 'a code of six figures, and the focus on Use a Password', (p) => p.on === 'Use a Password' && p.has(/^Code( \d){6}$/));
};

const checks = {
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
    await step('which stays in sight over the keyboard', () => undefined, 'the keyboard, and the password above it', (p) => typing() && p.on.startsWith('Password') && p.focus.bottom <= keyboardTop());
    await step('The password signs in', () => (type('test'), enter()), 'Home, with the focus on its picks or the first row', onHome);
  },

  /**
   * The TV's own home asks for the pictures of its row before anyone opens Marquee. Android keeps an app that it has started
   * for that from the network, and what the app finds out by then once put the focus on a note that was gone a moment later.
   */
  async 'started for a picture'() {
    shell(`am force-stop ${APP}`);
    shell(`content read --uri content://${APP}.tv/${'0'.repeat(32)}.jpg`);
    ok('Android starts Marquee for a picture of the row', !!shell(`pidof ${APP}`));
    await sleep(3000);
    await start();
    const page = await step('and opened then, Home has the focus on its picks', () => undefined, 'the focus on Play, on one of Home’s picks', onPick);
    ok('without a word about the server', !page.has('Try Again'));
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
    // Which is also how it shows that the focus really is there.
    await step('Right and OK open the page of the one that’s up', () => press('Right', 'OK'), 'a title’s page, with the focus on Play', (p) => /^(Play|Resume)/.test(p.on) && !p.has('More Info') && !rowOf(p));
    await step('Back returns to the picks', () => press('Back'), 'the focus on Home’s picks', onPick);
  },

  async title() {
    await home();
    const card = await toMovies();
    await step('OK opens it', () => press('OK'), `the page of ${TITLE}, with the focus on Play`, onTitle);
    const back = (p) => p.on === card.on && rowOf(p) === ROWS[1];
    await step('Back returns to its card', () => press('Back'), `the focus on ${card.on}, in ${ROWS[1]}`, back);
    await step('OK held down opens its menu', () => hold('OK'), 'the menu, with the focus on Play', (p) => p.on === 'Play' && p.has('Open'));
    await step('and Back closes that', () => press('Back'), `the focus on ${card.on}`, back);
  },

  async watchlist() {
    await home();
    const card = await toMovies();
    await step('OK opens it', () => press('OK'), `the page of ${TITLE}, with the focus on Play`, onTitle);
    await walk('Right leads to its bookmark', 'Right', 2, 'the focus on Add to Watchlist', (p) => p.on === 'Add to Watchlist');
    await step('which OK switches on', () => press('OK'), 'the focus on Remove from Watchlist', (p) => p.on === 'Remove from Watchlist');
    await step('Back returns to its card', () => press('Back'), `the focus on ${card.on}, in ${ROWS[1]}`, (p) => p.on === card.on && rowOf(p) === ROWS[1]);
    await step('and it’s in a row of its own above', () => press('Up'), `the focus on ${TITLE}, in Watchlist`, (p) => p.on.startsWith(TITLE) && rowOf(p) === 'Watchlist');
    await step('OK held down opens its menu', () => hold('OK'), 'the menu, with the focus on Play', (p) => p.on === 'Play' && p.has('Open'));
    await walk('Down leads to what takes it off', 'Down', 4, 'the focus on Remove from Watchlist', (p) => p.on === 'Remove from Watchlist');
    await step('and the row goes with the last one in it', () => press('OK'), `a card in ${ROWS[0]}, and no Watchlist`, (p) => rowOf(p) === ROWS[0] && isCard(p) && !p.has('Watchlist'));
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
    // The filters are there at once and the titles aren't: the focus has to wait for those.
    await fetch(`${SERVER}/mock?latency=2500`);
    await step('OK opens the long library', () => press('OK'), '600 items, and the focus on the first', (p) => p.has('600 items') && p.on.startsWith('Amber Archive'));
    await fetch(`${SERVER}/mock`);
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
    await step('Search on the keyboard leads to what was found', enter, 'the focus on Paper Lanterns, without the keyboard', (p) => !typing() && p.on.startsWith('Paper Lanterns, '));
    await step('Up leads back to the field', () => press('Up'), 'the focus on the field', (p) => p.on === 'lantern');
    if (typing()) await press('Back');
    await walk('Down leads to what was found', 'Down', 3, 'the focus on Paper Lanterns', (p) => p.on.startsWith('Paper Lanterns, '));
    await step('OK opens it', () => press('OK'), 'its page, with the focus on Play or Resume', (p) => /^(Play|Resume)/.test(p.on) && p.has('Paper Lanterns'));
    await step('Back returns to what was found', () => press('Back'), 'the focus on Paper Lanterns', (p) => p.on.startsWith('Paper Lanterns, '));
  },

  // Continue Watching on the TV's own home screen, and back again.
  async launcher() {
    await home();
    /** What Marquee has given the TV. */
    const given = () => {
      try {
        return JSON.parse(shell(`run-as ${APP} cat files/tv/row.json`)).map((x) => x.SeriesName ?? x.Name);
      } catch {
        return [];
      }
    };
    const has = (...titles) => until(() => titles.every((t) => given().includes(t)), WAIT, 500);
    ok('The TV gets what’s in Continue Watching', await has('Paper Lanterns', 'Harbor Lights'), given().join(', '));
    const said = await fetch(`${SERVER}/Sessions/Playing/Progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `MediaBrowser Token="${TOKEN}"` },
      body: JSON.stringify({ ItemId: 'm-5', MediaSourceId: 'm-5', PositionTicks: 80 * 1e7, IsPaused: true }),
    });
    if (!said.ok) throw new Error(`The server doesn’t take what another device watched: ${said.status}`);
    await press('Home');
    ok('What another device watched is there once Marquee is left, and comes first', (await has('Glass Harbor')) && given()[0] === 'Glass Harbor', given().join(', '));
    if (shell(`pm list packages ${LAUNCHER}`)) {
      const shown = (p) => ['Play Next', 'Glass Harbor', 'Paper Lanterns'].every((t) => p.has(t));
      // Now and then (once in seven starts when it was tried), the TV's home comes up with an empty row and keeps it so, whatever is in Android's store
      // and however often it's gone back to. Started afresh it has them, so only one without them three times in a row is a fault.
      const filled = () => until(() => { try { return shown(look()); } catch { return false; } }, WAIT, 250);
      for (let i = 0; i < 2 && !(await filled()); i++) {
        say('     (the TV’s home came up without a row, so it’s started afresh)');
        shell(`am force-stop ${LAUNCHER}`);
        await sleep(1500);
        await press('Home');
      }
      await step('The TV’s home shows them', () => undefined, 'Glass Harbor and Paper Lanterns under Play Next', shown, LAUNCHER);
      await walk('Down leads to the first', 'Down', 3, 'the focus on Glass Harbor', (p) => p.on.startsWith('Glass Harbor'), LAUNCHER);
      const before = told(/./).length;
      await step('OK plays it', () => press('OK'), 'the player, playing', () => inPlayer() && video() === 'PLAYING');
      await sleep(2000);
      await step('Back leads to Marquee’s Home', () => press('Back'), 'Home', (p) => !inPlayer() && p.has('Continue Watching'));
      const at = await until(() => Number(/pos=([\d.]+)/.exec(told(/Stopped/).slice(-1)[0])?.[1] ?? 0), 5000);
      ok('it went on from where it was left', told(/./).length > before && at > 70 && at < 120, `${at} s`);
      await press('Home');
      await sleep(4000);
      // The TV's home may still be where it was left. Home once more leads to its top.
      await press('Home');
      await sleep(2000);
      await walk('Down leads to it on the TV’s home again', 'Down', 3, 'the focus on Glass Harbor', (p) => p.on.startsWith('Glass Harbor'), LAUNCHER);
      await step('OK held down opens its menu', () => hold('OK'), 'a way to remove it', (p) => p.has(/remove/i), LAUNCHER);
      await walk('Down leads to Remove', 'Down', 4, 'the focus on it', (p) => /remove/i.test(p.on), LAUNCHER);
      await step('OK takes it out', () => press('OK'), 'the TV’s home without Glass Harbor', (p) => !p.has('Glass Harbor') && p.has('Paper Lanterns'), LAUNCHER);
      ok('and out of what Marquee has given it', await until(() => !given().includes('Glass Harbor'), WAIT, 500), given().join(', '));
      await start();
      await step('It’s out of Marquee’s own row too', () => undefined, 'Home without Glass Harbor', (p) => p.has('Continue Watching') && !p.has(/^Glass Harbor, .*left/));
    } else say('     (the rest needs a home screen that shows it)');
    await home();
    await toHeader('Settings');
    await step('OK opens Settings', () => press('OK'), 'Settings', (p) => p.has('Sign Out'));
    await walk('Up leads to Sign Out', 'Up', 3, 'the focus on Sign Out', (p) => p.on === 'Sign Out');
    await step('OK signs out', () => press('OK'), 'the sign-in page', (p) => p.has(/^(Connect to Jellyfin|Who’s Watching\?)$/) && !!p.focus);
    ok('and nothing is left for the TV', await until(() => !shell(`run-as ${APP} ls files`).split(/\s+/).includes('tv'), WAIT, 500));
    // (Or what Google advertises above everything now and then, with a Dismiss button.)
    if (shell(`pm list packages ${LAUNCHER}`)) await step('nor on its home', () => press('Home'), 'the TV’s home without them', (p) => (p.has('Favorite Apps') || p.has('Dismiss')) && !p.has('Paper Lanterns') && !p.has('Glass Harbor'), LAUNCHER);
  },
};

// ---------------------------------------------------------------- running them

const only = process.argv.slice(2);
const names = only.length ? ['a password', ...only] : Object.keys(checks);
begin();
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
      if (stopped) {
        ok('The TV’s system still answers', false, 'the emulator has stopped, so the rest wasn’t tried');
        break;
      }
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
