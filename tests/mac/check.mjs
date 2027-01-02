// Runs the real Mac app against the fake server, and checks what a person would see and get. It uses the mouse, the
// keyboard and the whole screen, which it films, so it's for GitHub's Macs (.github/workflows/mac.yml): there it may
// change the screen's size, the desktop and the settings for movement too.
//
//   CI=1 node tests/mac/check.mjs                 all of it
//   CI=1 node tests/mac/check.mjs 'full screen'   some of it
//
// Films, pictures and the app's log end up in check-mac/.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { appGone, begin, errors, film, finish, key, letGo, main, mock, mouse, ok, page, PROFILE, ROOT, say, screen, SERVER, sleep, startLine, startMac, startServer, stopAll, until, wideScreen, windowButton } from './app.mjs';
import { fills, inWords, LAP, MARK, movement, pattern } from './picture.mjs';

if (!process.env.CI) {
  console.error('This takes over the screen, films it, and changes its size for as long as it runs. Set CI=1 if that’s what you want.');
  process.exit(1);
}

// ---------------------------------------------------------------- the app and its player

/** The app's page, and the page its player's controls are in: a window of their own from macOS 26 on. */
let app;
let controls;
const FULL = { x: 0, y: 0, width: 1920, height: 1080 };
/** The window while a video plays, in the picture's shape, and before. */
const WINDOW = { x: 200, y: 120, width: 1100, height: 700 };
/** So few, on a slow virtual machine, are still a movement and not a jump. A Mac of one's own makes thirty. */
const STEPS = 2;
const SHAPED = { x: 200, y: 161, width: 1100, height: 619 };
const place = () => main('(({ x, y, width, height }) => ({ x, y, width, height }))(win.getBounds())');
const same = (a, b) => Object.keys(b).every((k) => Math.abs(a[k] - b[k]) <= 1);
const isAt = (where, ms = 4000) => until(async () => same(await place(), where), ms);
const isFull = (on, ms = 4000) => until(async () => (await main('win.isFullScreen()')) === on, ms);
const state = () => controls.eval('window.marquee.overlay.getState()');
/** Where something is on the screen, in the controls or in another page. */
const at = async (selector, page = controls) => {
  const [x, y] = await page.eval(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  const w = await place();
  return [Math.round(w.x + x), Math.round(w.y + y)];
};
/** Whether the controls show, and their window too. */
const seen = async () =>
  (await controls.eval(`!!document.querySelector('.ov.show:not(.turning)')`)) && (await main('(electron.BrowserWindow.getAllWindows().find((w) => w.getParentWindow())?.getOpacity() ?? 1) === 1'));

async function open(itemId, more = {}) {
  await app.eval(`(async () => {
    const session = await window.marquee.session.get();
    window.answered = undefined;
    void window.marquee.player.play({ session, itemId: '${itemId}', ...${JSON.stringify(more)} }).then((r) => (window.answered = r));
  })()`);
  if (!(await app.until(`(document.querySelector('.web-player video') || {}).currentTime > 0.5`, 20_000))) throw new Error(`${itemId} didn’t play: ${await app.eval('JSON.stringify(window.answered)')}`);
  controls = await page((url) => url.includes('#overlay'), 1500).catch(() => app);
  if (!(await isAt(SHAPED))) throw new Error(`The window didn’t take the picture’s shape: ${JSON.stringify(await place())}`);
}
async function close() {
  await app.eval('window.marquee.player.stop(), true');
  return app.until(`!document.querySelector('.web-player')`, 5000);
}

/** Films the way into full screen and back, each begun by what's given, and reads the film. */
async function intoFullScreen(name, go, back) {
  const button = await windowButton(2);
  let there = false;
  const seenIt = await film(name, 7, async () => {
    await go();
    there = await isFull(true, 2500);
    await sleep(1500);
    await back();
  });
  ok('it gets there', there);
  ok('and back, to its place', (await isFull(false)) && (await isAt(SHAPED)), await place());
  const way = movement(seenIt, SHAPED, FULL);
  ok('the whole picture grows into full screen and shrinks back', !way.faults.length && Math.min(...way.steps) >= STEPS, inWords(way));
  const now = await windowButton(2);
  // While they're hidden macOS has them at its own place.
  if (now.shown && button.shown) ok('the window’s buttons are where they were', Math.abs(now.x - button.x) <= 1 && Math.abs(now.y - button.y) <= 1, [button, now]);
}

// ---------------------------------------------------------------- what's checked

const checks = {
  async 'sign-in'() {
    app = await startMac();
    await app.until(`!!document.querySelector('.login input')`, 20_000);
    await sleep(1500);
    await main(`(win.setBounds(${JSON.stringify(WINDOW)}), true)`);
    await app.eval(`(() => { const f = document.querySelector('.login input'); f.focus(); f.select(); })()`);
    await app.type(SERVER);
    await key('Enter');
    ok('Enter on the keyboard sends the address', await app.until(`document.querySelectorAll('.login-person').length > 1`, 10_000));
    await app.eval(`[...document.querySelectorAll('.login-person')].find((e) => e.innerText.includes('tester')).click()`);
    await app.until(`!!document.querySelector('input[type=password]')`);
    await sleep(600);
    await app.eval(`document.querySelector('input[type=password]').focus()`);
    await app.type('test');
    await key('Enter');
    ok('and the password', await app.until(`!!document.querySelector('.nav')`, 10_000));
    await sleep(3000);
    await screen('home');
  },

  async header() {
    // It also moves the window, so whether a press gets through is for macOS to say, not only for the page.
    const buttons = await app.eval(`(() => {
      window.pressed = [];
      document.addEventListener('click', (e) => window.pressed.push([...document.querySelectorAll('.nav button')].indexOf(e.target.closest?.('button'))), true);
      return [...document.querySelectorAll('.nav button')].map((b, n) => { const r = b.getBoundingClientRect(); return { n, name: (b.title || b.ariaLabel || b.innerText).trim(), here: b.offsetWidth > 0 && !b.disabled, x: r.x + r.width / 2, y: r.y + r.height / 2 }; }).filter((b) => b.here);
    })()`);
    const dead = [];
    for (const b of buttons) {
      await mouse.click(WINDOW.x + b.x, WINDOW.y + b.y);
      if (!(await app.until(`window.pressed.at(-1) === ${b.n}`, 1500))) dead.push(b.name);
      await sleep(500);
    }
    ok('every button in the header takes a press', buttons.length > 6 && !dead.length, dead.length ? dead : buttons.map((b) => b.name));
    const home = buttons.find((b) => b.name === 'Home');
    await mouse.click(WINDOW.x + home.x, WINDOW.y + home.y);
    await sleep(800);
    await mouse.drag([WINDOW.x + 300, WINDOW.y + 30], [WINDOW.x + 390, WINDOW.y + 90]);
    ok('and the space beside them moves the window', await isAt({ x: WINDOW.x + 90, y: WINDOW.y + 60 }, 1500), await place());
    await main(`(win.setBounds(${JSON.stringify(WINDOW)}), true)`);
  },

  async pages() {
    // A change of page is over at once when the browser drops it, as it does if something that takes part in it goes.
    await app.eval(`(() => {
      const start = document.startViewTransition.bind(document);
      window.changes = [];
      document.startViewTransition = (update) => {
        const change = start(update);
        void change.ready.then(() => {
          const from = performance.now();
          void change.finished.then(() => window.changes.push(Math.round(performance.now() - from)));
        });
        return change;
      };
    })()`);
    // The header is where it was on every page, also with a mouse, for which macOS would keep a strip for its scroll bar.
    const header = () => app.eval(`(({ left, right }) => [left, right].map(Math.round).join('–') + (innerWidth > document.documentElement.clientWidth ? ' beside a scroll bar' : ''))(document.querySelector('.nav-tools').getBoundingClientRect())`);
    const was = await header();
    const [cut, moved, took] = [[], [], []];
    const here = 'main:not([hidden])';
    const steps = [
      ['a title', `${here} .card.poster`, 1],
      ['a person', `${here} .person`, 1],
      ['one of their titles', `${here} .card.poster`, 0],
      ['back', '.nav-back', 0],
      ['back', '.nav-back', 0],
      ['back to Home', '.nav-back', 0],
      ['a library', '.nav-tabs button', 1],
      ['Home', '.nav-tabs button', 0],
    ];
    for (const [name, selector, n] of steps) {
      if (!(await app.until(`document.querySelectorAll(${JSON.stringify(selector)}).length > ${n}`, 5000))) throw new Error(`${name}: there’s nothing to press`);
      await sleep(600);
      await app.eval(`(window.changes.length = 0, document.querySelectorAll(${JSON.stringify(selector)})[${n}].click())`);
      await app.until('window.changes.length', 3000);
      const ms = (await app.eval('window.changes[0]')) ?? 0;
      took.push(ms);
      if (ms < 300) cut.push(`${name}: ${ms} ms`);
      const now = await header();
      if (now !== was) moved.push(`${name}: ${now}`);
    }
    ok('every page comes with its whole movement', !cut.length, cut.length ? cut : took);
    ok('and the header stays where it is', !moved.length && !was.includes('beside'), moved.length ? moved : was);
  },

  async 'full screen'() {
    // GitHub's Macs ask for less movement; the app is to do what it does for everyone else.
    await main('(electron.systemPreferences.getAnimationSettings = () => ({ prefersReducedMotion: false }), true)');
    await open('m-4', { subtitleIndex: 2 });
    await sleep(3500);
    say('  by F, and back by Escape, while it plays');
    await intoFullScreen('playing', () => key('f'), () => key('Escape'));
    ok('it still plays', await app.until(`!document.querySelector('.web-player video').paused`, 500));

    say('  by the button in the controls, and back by it');
    const press = async () => {
      await mouse.to(700, 420);
      await mouse.to(720, 440);
      await until(seen, 3000);
      await sleep(300);
      await mouse.click(...(await at('button[title*="Full Screen"]')));
    };
    await intoFullScreen('button', press, press);

    say('  by the green button, while it’s paused');
    await key('Space');
    ok('Space on the keyboard pauses it', await app.until(`document.querySelector('.web-player video').paused`, 1500));
    await sleep(400);
    await intoFullScreen(
      'paused',
      async () => {
        const { x, y } = await windowButton(2);
        await mouse.to(x, y + 3);
        await sleep(250);
        await mouse.click(x, y);
      },
      async () => {
        // Off the green button: once the window is back macOS would open its own menu there, and what's asked for waits until that has closed.
        await mouse.to(720, 440);
        await key('f');
      },
    );
    ok('the controls are back', await until(seen, 3000));
    await screen('controls');
    ok('the video closes, and the window is as before', (await close()) && (await isAt(WINDOW)), await place());

    say('  without a video');
    const thereAndBack = async () => {
      await main('(win.setFullScreen(true), true)');
      ok('it gets there', (await isFull(true)) && (await isAt(FULL)), await place());
      await sleep(700);
      await main('(win.setFullScreen(false), true)');
      ok('and back, to its place', (await isFull(false)) && (await isAt(WINDOW)), await place());
    };
    say(`     ${path.basename(await film('home', 6, thereAndBack))}`);
    // Twice more with the page all green, so that a strip without it would show: over Home, which takes too long here to be
    // laid out on the way (SLOW_MS in macFullScreen.ts), and with nothing else there, which doesn't.
    for (const [name, rest, ms] of [['filled', 'block', 80], ['plain', 'none', 0]]) {
      await app.eval(`(() => {
        const cover = document.createElement('div');
        cover.id = 'cover';
        cover.style.cssText = 'position: fixed; inset: 0; z-index: 9999; background: #0f0';
        document.body.append(cover);
        document.getElementById('root').style.display = '${rest}';
        window.onresize = () => {
          window.sizes.push(innerWidth);
          for (const end = performance.now() + ${ms}; performance.now() < end; );
        };
      })()`);
      // These machines stall for a moment now and then, and that leaves a strip beside any page: one film of three has to be without.
      let right = false;
      let what = '';
      try {
        for (let i = 0; i < 3 && !right; i++) {
          if (i) say(`     once more, after ${what}`);
          await app.eval('(window.sizes = [], 1)');
          const filled = fills(await film(name, 6, thereAndBack), WINDOW, FULL);
          const between = await app.eval(`window.sizes.filter((w) => w > ${WINDOW.width} && w < ${FULL.width}).length`);
          right = !filled.faults.length && Math.min(...filled.steps) >= STEPS;
          what = `${between} sizes in between, ${inWords(filled)}`;
        }
      } finally {
        await app.eval(`(document.getElementById('cover').remove(), document.getElementById('root').style.display = '', window.onresize = null, 1)`);
      }
      ok('the page fills its window on the whole way', right, what);
      ok('and is as large as its window again', await app.eval(`innerWidth === ${WINDOW.width} && innerHeight === ${WINDOW.height}`));
    }
  },

  async keys() {
    // The controls are in a window of their own, which has the keyboard. What takes it away has to give it back.
    await open('m-4');
    await sleep(3000);
    const paused = (on) => app.until(`document.querySelector('.web-player video').paused === ${on}`, 1500);
    /** Whether their page still draws. Chromium has it stop a second after it takes their window for covered. */
    const draw = () =>
      controls.eval(`new Promise((done) => { let n = 0; const next = () => (++n < 5 ? requestAnimationFrame(next) : done(true)); next(); setTimeout(() => done(false), 1500); })`);
    const works = async (when) => {
      await sleep(1300);
      ok(`the controls draw ${when}`, await draw());
      await key('Space');
      const stopped = await paused(true);
      await key('Space');
      ok(`Space pauses and plays on ${when}`, stopped && (await paused(false)));
    };
    ok('no button is marked as the keyboard’s', await controls.eval(`!document.querySelector('.ov :focus-visible')`));
    await works('as it opened');
    const edge = [SHAPED.x + SHAPED.width / 2, SHAPED.y + 14];
    await mouse.click(...edge);
    await works('after a press on the edge the window moves by');
    await mouse.drag(edge, [edge[0] + 90, edge[1] + 60]);
    ok('and it does', await isAt({ x: SHAPED.x + 90, y: SHAPED.y + 60 }, 1500), await place());
    await main(`(win.setBounds(${JSON.stringify(SHAPED)}), true)`);
    await mouse.to(720, 440);
    await main('(electron.app.hide(), true)');
    await sleep(700);
    await main('(electron.app.show(), electron.app.focus({ steal: true }), true)');
    await works('after the app was hidden');
    await main('(win.minimize(), true)');
    await sleep(1200);
    await main('(win.restore(), true)');
    await sleep(700);
    await works('back from the Dock');
    execFileSync('open', [path.join(ROOT, 'node_modules/electron/dist/Electron.app')]); // as a click on its icon there does
    await works('after a click on the Dock icon');
    ok('the window’s buttons show', (await windowButton(0)).shown);
    await until(seen, 3000);
    await mouse.click(...(await at('.ov-close')));
    ok('Close closes the video', (await app.until(`!document.querySelector('.web-player')`, 3000)) && (await isAt(WINDOW)), await place());
  },

  async previews() {
    // The server's own pictures can't be had, so the controls make them out of the file. The white mark on the film goes
    // across once in LAP seconds, and says which moment a picture is of.
    await mock('file=m-4:bars.mkv&fail=Trickplay');
    await open('m-4');
    await mouse.to(720, 440);
    await until(seen, 3000);
    const line = await controls.eval(`(() => { const r = document.querySelector('.tl-track').getBoundingClientRect(); return [r.x, r.y + r.height / 2, r.width]; })()`);
    const w = await place();
    for (const f of [0.3, 0.62]) {
      const t = Date.now();
      await mouse.to(Math.round(w.x + line[0] + line[2] * f), Math.round(w.y + line[1]));
      // The film's key frames are 250 frames apart.
      const moment = Math.floor((180 * f * 24) / 250) * (250 / 24);
      const at = () =>
        controls.eval(`(() => {
          const c = document.querySelector('canvas.tl-picture');
          const row = c?.getContext('2d').getImageData(0, Math.round(c.height * ${MARK}), c.width, 1).data;
          const white = row ? Array.from({ length: c.width }, (_, x) => x).filter((x) => [0, 1, 2].every((i) => row[4 * x + i] > 200)) : [];
          return white.length ? (white[0] + white.at(-1) + 1) / 2 / c.width : null;
        })()`);
      const right = await until(async () => Math.abs((await at()) - (moment % LAP) / LAP) < 0.015, 6000);
      ok(`a picture made of the film shows over the timeline at ${Math.round(180 * f)} s`, right, { mark: await at(), expected: (moment % LAP) / LAP, ms: Date.now() - t });
      await sleep(300);
      await screen('preview');
    }
    ok('it stays while the pointer does', await controls.eval(`!!document.querySelector('.tl-tip canvas')`));
    await close();
    await mock('file=m-4:bars.mkv');
  },

  async skipping() {
    const when = (that, ms = 6000) => until(async () => that(await state()), ms);
    // The server has no marks for this one. Its chapters say what they are.
    await open('s-2-s1-e2', { startTicks: 0 });
    ok('a chapter called Opening has Skip Intro', await when((s) => s.prompt?.label === 'Skip Intro'), (await state()).prompt);
    await key('Enter');
    ok('which goes to the next chapter', await when((s) => s.position >= 20 && !s.prompt), (await state()).position);
    await controls.eval(`window.marquee.overlay.cmd({ type: 'seek', to: 151 })`);
    ok('the one called Ending has Skip Credits', await when((s) => s.prompt?.label === 'Skip Credits'), (await state()).prompt);
    await key('Enter');
    ok('and over the preview at the end comes Up Next', await when((s) => s.position >= 165 && s.prompt?.kind === 'next'), (await state()).prompt);
    await close();
    // Nor are the chapters of these named. One as long as a song is in all of them.
    await open('s-3-s1-e2', { startTicks: 0 });
    ok('one that’s as long as a song in every episode has it too', await when((s) => s.prompt?.label === 'Skip Intro', 9000), [(await state()).position, (await state()).prompt]);
    await key('Enter');
    ok('up to where it ends', await when((s) => s.position >= 90 && !s.prompt), (await state()).position);
    // How large and how high subtitles are is this show's.
    const look = async () => [(await state()).props['sub-scale'], (await state()).props['sub-pos'], (await state()).ofShow];
    await controls.eval(`window.marquee.overlay.cmd({ type: 'set', prop: 'sub-scale', value: 1.5 })`);
    await controls.eval(`window.marquee.overlay.cmd({ type: 'set', prop: 'sub-pos', value: 90 })`);
    await sleep(400);
    ok('a show’s subtitles are made larger', String(await look()) === '1.5,90,true', await look());
    await close();
    await open('m-3', { startTicks: 0 });
    ok('a movie’s aren’t', String(await look()) === '1,100,false', await look());
    await close();
    await open('s-3-s1-e1', { startTicks: 0 });
    ok('another episode’s are', String(await look()) === '1.5,90,true', await look());
    await close();
  },

  async 'a video opens'() {
    // Only the main window's buttons have their colour, and it's the main one as long as it doesn't say otherwise.
    await main(`(globalThis.lost = 0, win.on('blur', () => globalThis.lost++), true)`);
    const way = await film('opens', 6, async () => {
      await mouse.click(...(await at('.hero-body.on .btn.primary', app)));
      ok('Play on Home plays it', await app.until(`(document.querySelector('.web-player video') || {}).currentTime > 0.5`, 6000));
      ok('in a window of its shape', await isAt(SHAPED), await place());
      await sleep(800);
      await key('Escape');
      ok('and Escape closes it', (await app.until(`!document.querySelector('.web-player')`, 3000)) && (await isAt(WINDOW)), await place());
    });
    ok('the window’s buttons kept their colour', (await main('globalThis.lost')) === 0);
    // macOS shows a window with what was on it last.
    if (controls !== app) ok('nothing of this video is left on the controls’ window', await controls.eval(`!document.querySelector('.ov')`));
    say(`     ${path.basename(way)}`);
  },

  /** The last one: it ends the app. */
  async quitting() {
    const quits = async () => {
      await main('(setTimeout(() => electron.app.quit(), 1000), true)');
      letGo();
      await sleep(1000);
      const t = Date.now();
      await until(appGone, 12_000);
      return appGone() ? `${((appGone() - t) / 1000).toFixed(1)} s` : '';
    };
    const usual = await quits();
    ok('it ends when it’s asked to', usual, usual);
    // One of this check's own in place of this Mac's, and locked: macOS asks for its password, and nobody answers.
    const keychain = path.join(PROFILE, 'check.keychain-db');
    for (const what of ['create-keychain -p check', 'default-keychain -s', 'list-keychains -s', 'lock-keychain']) execFileSync('security', [...what.split(' '), keychain]);
    app = await startMac({ keychain: true });
    ok('it says that it waits for the keychain', await app.until(`document.body.innerText.includes('Waiting for macOS')`, 10_000));
    await screen('keychain');
    const asked = await quits();
    ok('and ends all the same', asked, asked);
  },
};

// ---------------------------------------------------------------- running them

begin();
fs.writeFileSync(path.join(PROFILE, 'settings.json'), '{}');
say(`The screen is ${wideScreen()}`);
const only = process.argv.slice(2);
const names = only.length ? ['sign-in', ...only] : Object.keys(checks);
pattern(path.join(ROOT, '.mock-media', 'bars.mkv'));
try {
  await startServer();
  await startLine();
  await mock('file=m-4:bars.mkv');
  for (const name of names) {
    say(`\n${name}`);
    const t = Date.now();
    try {
      await checks[name]();
      ok('nothing went wrong in the pages', !errors.length, errors);
    } catch (e) {
      ok('it went to the end', false, e.stack);
      await screen(`${name}-failed`);
      await app?.eval('window.marquee.player.stop()').catch(() => undefined);
    }
    if (name !== 'quitting') ok('the app still runs', !appGone());
    errors.length = 0;
    say(`     ${((Date.now() - t) / 1000).toFixed(1)} s`);
    if (appGone()) break;
  }
} finally {
  await sleep(500);
  await stopAll();
}
finish();
