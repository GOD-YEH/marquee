// Runs the real Windows app, with the real mpv, against the fake server, and checks what a person
// would see and get. It uses the mouse, the keyboard and the whole screen, so leave the computer alone
// meanwhile (a few minutes). GitHub runs it for every change to the app (.github/workflows/windows.yml).
//
//   npm run fetch-mpv; npm run build; node tests/windows/check.mjs            all of it
//   node tests/windows/check.mjs keys mouse                                   some of it
//
// Pictures of the screen, the app's log and mpv's end up in check-windows/.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  appGone, appSaid, appWindow, begin, closeWindow, controlsWindow, dragWhole, errors, finish, front, hold, holding, inside, isMaximized, isMinimized, key, line, mock, mouse, mpv, mpvWindows, ok, OUT, page, pageAt, pipes,
  PROFILE, restore, say, screen, SERVER, sleep, startApp, startLine, startServer, stopAll, told, under, until, windows,
} from './app.mjs';

// ---------------------------------------------------------------- the app and its player

/** The app's page, and the controls' page while a video is open. */
let app;
let controls;
const state = () => controls.eval('window.marquee.overlay.getState()');
const cmd = (c) => controls.eval(`window.marquee.overlay.cmd(${JSON.stringify(c)})`);
const settings = (patch) => app.eval(`window.marquee.settings.set(${JSON.stringify(patch)}).then(() => true)`);
const near = (a, b, by) => Math.abs(a - b) <= by;
/** Waits until the player's state is as `test` says. */
const when = (test, ms = 3000, every = 50) => until(async () => ((s) => test(s) && s)(await state()), ms, every);
const message = () => app.eval(`document.querySelector('.toast:not(.leaving)')?.innerText.replace(/\\n+/g, ' | ') ?? ''`);

/** Asks the page to play something, without waiting for it. */
const ask = (itemId, more = {}) =>
  app.eval(`(async () => {
    const session = await window.marquee.session.get();
    window.answered = undefined;
    void window.marquee.player.play({ session, itemId: '${itemId}', ...${JSON.stringify(more)} }).then((r) => (window.answered = r));
  })()`);
/** Waits until what was asked for plays, and its picture and the controls are there. */
async function plays(what, ms = 25_000) {
  const there = await until(async () => {
    if (!controls?.open) controls = await page((url) => url.includes('#overlay'), 1000);
    const s = await state();
    return !s.loading && !s.opening && s.position > 0 && !!controlsWindow() && app.eval('!!window.answered?.ok');
  }, ms);
  if (!there) throw new Error(`${what} didn’t play: ${JSON.stringify([await app.eval('window.answered'), controls?.open && (await state()), await message()])}`);
}
async function open(itemId, more) {
  await ask(itemId, more);
  await plays(itemId);
}
/** Waits until the player has gone altogether. */
const gone = (ms = 8000) => until(() => !mpvWindows().length && !pipes().length, ms);
const inFront = () => until(() => front().title === 'Marquee' && !mpvWindows().length, 3000);
async function close() {
  if (!mpvWindows().length) return;
  await app.eval('window.marquee.player.stop()');
  if (!(await gone())) throw new Error('The player didn’t close.');
}
/** Whether the video is moving. */
async function moving(ms = 900) {
  const a = (await state()).position;
  await sleep(ms);
  // A machine without a graphics card can need a moment more, right after the start above all.
  return until(async () => (await state()).position - a > ms / 3000, 3 * ms);
}
/** Where something in the controls is on the screen (its centre). */
async function at(selector) {
  const w = controlsWindow();
  const r = await controls.eval(`(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2, r.width, r.height]; })()`);
  if (!w || !r) throw new Error(`There’s no ${selector}.`);
  return { x: w.x + r[0], y: w.y + r[1], width: r[2], height: r[3] };
}
const button = (title) => at(`button[title^="${title}"]`);
async function press(selector) {
  const b = await at(selector);
  await mouse.click(b.x, b.y);
}
/** Moves the mouse over the picture, so the controls come up. */
async function wake() {
  const w = controlsWindow();
  await mouse.to(w.x + w.width / 2, w.y + w.height / 3);
  await mouse.to(w.x + w.width / 2 + 12, w.y + w.height / 3 + 4);
  await controls.until(`!!document.querySelector('.ov.show')`, 2000);
  await sleep(350);
}
/** Points at the timeline in two places. There's a picture of each, which the controls have made out of the video's file. */
async function previews(what) {
  // Spots all over it, or nothing: the server's own pictures aren't on a canvas.
  const picture = () =>
    controls.eval(`(() => {
      const c = document.querySelector('canvas.tl-picture');
      const spot = (x, y) => [...c.getContext('2d').getImageData(x * c.width, y * c.height, 1, 1).data.slice(0, 3)].join();
      return c && [0.1, 0.5, 0.9].flatMap((y) => [0.1, 0.3, 0.5, 0.7, 0.9].map((x) => spot(x, y)));
    })()`);
  await wake();
  const line = await at('.tl-track');
  const seen = [];
  for (const f of [0.35, 0.8]) {
    const t = Date.now();
    await mouse.to(line.x + line.width * (f - 0.5), line.y);
    const now = await until(async () => {
      const p = await picture();
      return p && new Set(p).size > 1 && String(p) !== String(seen.at(-1)?.now) && p;
    }, 5000, 15);
    // What's there instead, and where it points, when it isn't another picture.
    seen.push({ now, ms: Date.now() - t, ...(!now && { instead: await picture(), over: await controls.eval(`document.querySelector('.tl-tip')?.innerText`) }) });
    await sleep(300);
    await screen('preview');
  }
  ok(`pictures ${what}`, seen.every((x) => x.now), seen);
  const lines = async (on) => (await (await mpv()).get('sub-visibility')) === on;
  ok('the lines step aside for them', await until(() => lines(false), 2000));
  await wake();
  ok('and come back', await until(() => lines(true), 2000));
}
/** The header's buttons that can be pressed now (Back can't on Home), each with its middle on the screen. */
async function header() {
  const o = pageAt(appWindow());
  const all = await app.eval(`[...document.querySelectorAll('.nav button')].filter((b) => b.offsetWidth && !b.disabled).map((b) => { const r = b.getBoundingClientRect(); return { name: (b.title || b.ariaLabel || b.innerText).trim(), on: b.ariaCurrent === 'page', x: r.x + r.width / 2, y: r.y + r.height / 2, left: r.x, right: r.right }; })`);
  return all.map((b) => ({ ...b, x: o.x + b.x, y: o.y + b.y, left: o.x + b.left, right: o.x + b.right }));
}
/** Goes to a place in the app by its button in the header, with the mouse: the header also moves the window, and only
    a real press shows which of the two it does. */
async function go(name) {
  const find = async () => (await header()).find((b) => b.name.startsWith(name));
  const b = await find();
  if (!b) throw new Error(`There’s no ${name} in the header.`);
  await mouse.click(b.x, b.y);
  ok(`${name} in the header opens`, await until(async () => (await find())?.on, 3000));
  await sleep(1600);
}
/** Clicks something in the app's page: `find` is what gives it there. */
async function click(find) {
  const r = await app.eval(`(async () => {
    const e = ${find};
    e?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const r = e?.getBoundingClientRect();
    return r && [r.x + r.width / 2, r.y + r.height / 2];
  })()`);
  if (!r) throw new Error(`There’s no ${find}.`);
  const o = pageAt(appWindow());
  await mouse.click(o.x + r[0], o.y + r[1]);
}
async function signIn() {
  await app.eval(`(() => { const f = document.querySelector('.login input'); f.focus(); f.select(); })()`);
  await app.type(SERVER);
  await key('Enter');
  ok('it finds the server and asks who’s watching', await app.until(`document.querySelectorAll('.login-person').length > 1`, 15_000));
  await sleep(700);
  await screen('who');
  await app.eval(`[...document.querySelectorAll('.login-person')].find((e) => e.innerText.includes('tester')).click()`);
  ok('it asks for the password', await app.until(`!!document.querySelector('input[type=password]')`));
  await sleep(700);
  await app.eval(`document.querySelector('input[type=password]').focus()`);
  await app.type('test');
  await key('Enter');
  return app.until(`!!document.querySelector('.nav')`, 10_000);
}

// ---------------------------------------------------------------- the checks

const checks = {
  async 'sign-in'() {
    const t = Date.now();
    app = await startApp();
    ok('the app opens on the sign-in page', await app.until(`!!document.querySelector('.login input')`, 20_000), `${Date.now() - t} ms`);
    await sleep(900);
    const w = appWindow();
    ok('its window is in front', w && front().hwnd === w.hwnd, front());
    await screen('sign-in');
    ok('it signs in', await signIn());
    await app.until(`!!document.querySelector('.hero-body.on .btn.primary')`, 10_000);
    await sleep(2500);
    await screen('home');
  },

  async player() {
    await settings({ fullscreen: false });
    const t = Date.now();
    const since = () => Date.now() - t;
    await app.click('.hero-body.on .btn.primary');
    const seen = {};
    await until(() => mpvWindows().length && (seen.mpv = since()), 20_000, 15);
    await screen('at-first');
    controls = await page((url) => url.includes('#overlay'));
    await until(() => controlsWindow() && (seen.controls = since()), 20_000, 15);
    const first = await state();
    const black = await controls.until(`!!document.querySelector('.ov-curtain')`, 3000, 15);
    await sleep(250);
    await screen('opening');
    ok('the controls are there before the picture, with the title', !!first.title && first.opening, { title: first.title, opening: first.opening, loading: first.loading });
    ok('over black', black);
    ok('behind them', await controls.eval(`(() => {
      const [curtain, close] = ['.ov-curtain', '.ov-close'].map((x) => document.querySelector(x));
      if (!curtain) return true;
      curtain.style.pointerEvents = 'auto';
      const r = close.getBoundingClientRect();
      const on = close.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      curtain.style.pointerEvents = '';
      return on;
    })()`));
    ok('it plays', await when((s) => !s.opening && !s.loading && s.position > 0, 20_000, 15));
    seen.picture = since();
    say(`     mpv’s window after ${seen.mpv} ms, the controls after ${seen.controls} ms, the picture after ${seen.picture} ms`);
    await sleep(1200);
    await screen('playing');
    const s = await state();
    ok('the video moves', await moving(1500));
    ok('its length, sound and subtitles are known', near(s.duration, 180, 1) && s.tracks.some((x) => x.type === 'audio') && s.tracks.filter((x) => x.type === 'sub').length === 3, s.tracks.map((x) => [x.type, x.id, x.lang, x.title, x.selected ? 'on' : '', x.external ? 'file' : ''].join(' ')));
    ok('its sound is on', s.tracks.some((x) => x.type === 'audio' && x.selected));
    ok('mpv can draw the glass and the picture modes', s.glass && s.pictureMode, { glass: s.glass, pictureMode: s.pictureMode });
    const [video, over] = [mpvWindows()[0], controlsWindow()];
    ok('the controls belong to mpv’s window and have the keyboard', over && front().hwnd === over.hwnd, { front: front().cls, title: front().title });
    ok('they cover the picture', over && over.width <= video.width && over.width > video.width - 40 && over.height > video.height - 80, { video: [video.x, video.y, video.width, video.height], over: over && [over.x, over.y, over.width, over.height] });
    const m = await mpv();
    say(`     drawn by ${await m.get('current-vo')} on ${await m.get('current-gpu-context').catch(() => '?')}, decoded by ${(await m.get('hwdec-current').catch(() => '')) || 'the processor'}, sound by ${await m.get('current-ao').catch(() => 'nothing')}, ${await m.get('frame-drop-count')} frames dropped`);
    // With a long line showing, which the sheet mustn't lie over: mpv draws it on top of everything.
    await cmd({ type: 'sid', id: s.tracks.find((x) => x.type === 'sub').id });
    await cmd({ type: 'seek', to: 51.5 });
    await sleep(800);
    await cmd({ type: 'toggle-pause' });
    await wake();
    await press('button[title="Audio & Video"]');
    const tabs = (await controls.until(`(() => { const b = [...document.querySelectorAll('.ov .sheet-foot .seg button')].map((x) => x.innerText); return b.length && b; })()`, 2000)) ?? [];
    const places = [];
    for (const tab of tabs) {
      await controls.eval(`[...document.querySelectorAll('.ov .sheet-foot .seg button')].find((x) => x.innerText === ${JSON.stringify(tab)}).click()`);
      await sleep(700);
      await screen(`options-${tab.toLowerCase().replace(/\W+/g, '-')}`);
      const at = await controls.eval(`(() => { const [s, b] = ['.sheet', '.bar'].map((x) => document.querySelector(x).getBoundingClientRect()); return { gap: b.top - s.bottom, wider: s.width - b.width, top: (s.top / innerHeight) * 100 }; })()`);
      places.push({ tab, ...at, lines: await m.get('sub-pos') });
    }
    m.close();
    ok('there’s a sheet of options', tabs.length > 1, tabs);
    ok('it stands on the bar, as wide as that', places.every((x) => near(x.gap, 8, 1) && near(x.wider, 0, 1)), places);
    ok('and the subtitles stand on it', places.every((x) => x.lines < x.top && x.lines > x.top - 4), places);
    await key('Escape');
    await sleep(500);
    const t1 = Date.now();
    await key('q');
    const off = await until(() => !mpvWindows().length && Date.now() - t1, 5000, 10);
    ok('it closes at once', off && off < 400, `${off} ms`);
    ok('the app is in front again', await inFront(), front());
    ok('mpv has gone', await gone());
    ok('the server heard that it stopped', await until(() => told(/Stopped/).length === 1, 3000), told(/Stopped/).at(-1));
    // How the next one comes up, picture by picture.
    await ask('m-2');
    await until(() => mpvWindows().length, 20_000, 10);
    for (let i = 0; i < 6; i++) await screen('coming-up');
    await plays('m-2');
    await close();
    ok('every request signed in the new way', !told(/refused old/).length);
  },

  async keys() {
    await open('s-1-s1-e3', { startTicks: 800_000_000 });
    const s0 = await state();
    await key('Space');
    ok('Space pauses', await when((s) => s.paused));
    await key('Space');
    ok('and goes on', await when((s) => !s.paused));
    const jump = async (k, by) => {
      const from = (await state()).position;
      await key(k);
      const went = await when((s) => near(s.position - from, by, 3));
      ok(`${k} goes ${by} s`, went, [from, (await state()).position]);
      await sleep(500);
    };
    await jump('Shift+ArrowRight', 60);
    await jump('Shift+ArrowLeft', -60);
    await jump('ArrowRight', 10);
    await jump('ArrowLeft', -10);
    // "What did they say?": a skip back shows the words, up to where one came from. Nobody has chosen them.
    {
      const m = await mpv();
      const words = () => m.get('sub-text').catch(() => '');
      const chosen = async () => (await state()).tracks.find((x) => x.type === 'sub' && x.selected)?.id ?? 'no';
      const before = await chosen();
      await cmd({ type: 'sid', id: 'no' });
      await cmd({ type: 'seek', to: 101 });
      await wake(); // the mouse may still lie on the bar, which keeps the controls
      ok('left alone, the controls go', await controls.until(`!!document.querySelector('.ov.idle')`, 6000));
      ok('without subtitles there are no words', (await chosen()) === 'no' && !(await words()), await words());
      const from = (await state()).position;
      await key('ArrowLeft');
      ok('a skip back shows what’s said', await until(words, 3000), await words());
      ok('without the controls', await controls.eval(`!!document.querySelector('.ov.idle')`));
      await screen('what-did-they-say');
      ok('the sheet still says Off', (await chosen()) === 'no');
      ok('and the words go again', await until(async () => (await state()).position > from + 2 && !(await words()) && !Number(await m.get('sid')), 15_000), [from, (await state()).position, await words()]);
      await cmd({ type: 'sid', id: before });
      m.close();
    }
    await key('ArrowDown');
    ok('Down turns the sound down', await when((s) => s.volume === s0.volume - 5), (await state()).volume);
    await key('m');
    ok('M mutes', await when((s) => s.muted));
    await key('m');
    ok('and brings the sound back', await when((s) => !s.muted));
    const names = [];
    for (let i = 0; i < 4; i++) {
      await key('s');
      await sleep(400);
      names.push((await state()).notice?.text);
    }
    ok('S goes through the subtitles and says which', new Set(names).size === 4, names);
    await key('a');
    await sleep(400);
    ok('A says there’s only one sound track', (await state()).notice?.text === 'Only one audio track', (await state()).notice);
    await key('x');
    ok('X moves the subtitles', await when((s) => s.props['sub-delay'] === 0.1));
    await key('i');
    const stats = await controls.until(`(() => { const b = document.querySelector('.ov-stats'); return b && [...b.querySelectorAll('dt')].map((x) => x.innerText + ': ' + x.nextElementSibling.innerText); })()`, 3000);
    ok('I shows the statistics', stats?.length > 6, stats);
    await wake();
    await screen('statistics');
    await key('i');
    ok('and hides them', await controls.until(`!document.querySelector('.ov-stats')`, 2000));
    // Windows hands this key to mpv as well as to the controls, sometimes a little later.
    const once = [];
    for (const held of [30, 60, 120, 250, 30, 60, 120, 250]) {
      const was = (await state()).paused;
      await key('MediaPlayPause', held);
      await sleep(700);
      once.push((await state()).paused !== was);
    }
    ok('the keyboard’s Play key pauses and goes on, once for each press', once.every(Boolean), once);
    ok('and the video plays', await when((s) => !s.paused));
    const m = await mpv();
    let pauses = 0;
    await m.watch('pause', () => pauses++);
    await sleep(200);
    pauses = 0;
    await hold('Space', 1200);
    ok('holding Space down pauses once', (await when((s) => s.paused)) && pauses === 1, pauses);
    await key('Space');
    await when((s) => !s.paused);
    const from = (await state()).position;
    await hold('ArrowLeft', 900);
    await sleep(500);
    ok('holding an arrow keeps going', from - (await state()).position > 25, (await state()).position - from);
    m.close();
    await key('f');
    ok('F goes full screen', await when((s) => s.fullscreen));
    await sleep(900);
    const [video, over] = [mpvWindows()[0], controlsWindow()];
    ok('over the whole screen, controls too', video.x === 0 && video.y === 0 && over.width === video.width && over.height === video.height, [video.width, video.height, over.width, over.height]);
    await wake();
    await screen('full-screen');
    ok('and they’re back', await controls.until(`!!document.querySelector('.ov.show:not(.turning)') && getComputedStyle(document.querySelector('.ov-dock')).opacity === '1'`, 2000));
    ok('with no ring around anything', !(await controls.eval(`!!document.querySelector(':focus-visible')`)));
    await press('button[title="Subtitles"]');
    await sleep(900);
    await screen('full-screen-options');
    await key('Escape');
    await sleep(300);
    await key('Escape');
    // Without a graphics card that can take a few seconds.
    ok('Esc leaves full screen first', (await when((s) => !s.fullscreen, 8000)) && mpvWindows().length === 1);
    await sleep(700);
    await key('Escape');
    ok('then closes the player', await gone());
    await open('m-3');
    ok('the sound is as loud as it was left', (await state()).volume === s0.volume - 5, (await state()).volume);
    await sleep(1500); // Windows hands the key to what it has heard is playing
    await key('MediaStop');
    ok('the keyboard’s Stop key closes the player', await gone());
    ok('the app is in front again', await inFront(), front());
    await close();
  },

  async silent() {
    // To keep up with the sound mpv leaves frames out. Without sound it plays in slow motion instead.
    await open('m-2');
    const m = await mpv();
    await m.command('set_property', 'aid', 'no');
    await cmd({ type: 'seek', to: 60 });
    // Right after a jump mpv doesn't say yet where it is.
    await until(async () => (await m.get('time-pos')) > 60, 5000);
    /** How fast it plays: 1 is as it should. */
    const pace = async (what) => {
      const [at, dropped, t] = [await m.get('time-pos'), await m.get('frame-drop-count'), Date.now()];
      await sleep(2000);
      const fast = (((await m.get('time-pos')) - at) * 1000) / (Date.now() - t);
      say(`     ${what}: ${fast.toFixed(2)} times as fast as it should, ${(await m.get('frame-drop-count')) - dropped} frames left out`);
      return fast;
    };
    const before = await pace('without sound');
    if (before < 0.75) {
      ok('slow motion: the picture is drawn more lightly by itself', await until(async () => (await m.get('dscale')) === 'bilinear', 15_000));
      await sleep(1000);
      const after = await pace('drawn as lightly as possible');
      ok('then it’s faster', after > 0.9 || after > before * 2);
    }
    m.close();
    await close();
  },

  async drawing() {
    // GitHub's machine has no graphics card, so the best scaling is far too much for it.
    await open('m-2');
    let m = await mpv();
    const get = (p) => m.get(p).catch(() => undefined);
    const busy = () => os.cpus().reduce((n, c) => [n[0] + c.times.user + c.times.sys, n[1] + c.times.user + c.times.sys + c.times.idle], [0, 0]);
    /** The share of the frames that came too late in the next few seconds. */
    const measure = async (what) => {
      const [dropped, at, cpu] = [await get('frame-drop-count'), await get('time-pos'), busy()];
      await sleep(3000);
      const [late, frames, after] = [(await get('frame-drop-count')) - dropped, ((await get('time-pos')) - at) * 24, busy()];
      const passes = (await get('vo-passes'))?.fresh ?? [];
      const ms = (n) => (n / 1e6).toFixed(1);
      say(`     ${what}: ${late} of ${Math.round(frames)} frames late; processors ${Math.round((100 * (after[0] - cpu[0])) / (after[1] - cpu[1]))} % busy; drawing takes ${ms(passes.reduce((n, p) => n + p.avg, 0))} ms${passes.length ? ` (${passes.filter((p) => p.avg > 500_000).map((p) => `${p.desc} ${ms(p.avg)}`).join(', ')})` : ''}`);
      return late / frames;
    };
    const before = await measure('as well as mpv can');
    if (before < 0.3) return say('     This computer keeps up, so there’s nothing more to see here.');
    // In a window, and with the controls over the picture, Windows itself needs these processors to put the screen
    // together, some machines' more than others'.
    const better = (late) => late < 0.1 || late < before / 2;
    const t = Date.now();
    ok('frames come too late: the picture is drawn more lightly by itself', await until(async () => (await get('dscale')) === 'bilinear', 15_000), `${Date.now() - t} ms`);
    // First it plays what it's behind with, faster than it should, and goes on leaving frames out for it.
    let lightly = 1;
    for (let i = 0; i < 4 && !better(lightly); i++) lightly = await measure('as lightly as possible');
    ok('then far fewer do', better(lightly));
    ok('without the glass and the shaders', !(await state()).glass && !(await get('glsl-shaders'))?.length, await get('glsl-shaders'));
    await wake();
    ok('with the controls too', better(await measure('with the controls')));
    await wake();
    await press('button[title="Audio & Video"]');
    await sleep(600);
    ok('and the sheet', better(await measure('with the sheet')));
    await screen('drawing-sheet');
    await key('Escape');
    await key('f');
    await sleep(4500);
    ok('in full screen it keeps up', (await measure('in full screen')) < 0.1);
    await wake();
    ok('with the controls there too', better(await measure('in full screen with the controls')));
    m.close();
    await close();
    await open('m-3');
    m = await mpv();
    ok('the next video starts that way', (await get('dscale')) === 'bilinear');
    m.close();
    await close();
  },

  async mouse() {
    await open('m-2');
    await wake();
    ok('moving the mouse brings the controls', await controls.eval(`!!document.querySelector('.ov.show')`));
    await sleep(3600);
    ok('they go when it rests', await controls.eval(`!!document.querySelector('.ov.idle')`));
    await screen('controls-hidden');
    await wake();
    const play = await button('Pause');
    await mouse.to(play.x, play.y);
    await sleep(3600);
    ok('they stay while it’s on them', await controls.eval(`!!document.querySelector('.ov.show')`));
    await screen('controls');
    await mouse.click(play.x, play.y);
    ok('the button pauses', await when((s) => s.paused));
    ok('and keeps no ring around it', await controls.eval(`document.activeElement === document.body`));
    await key('Tab');
    await sleep(300);
    ok('Tab shows where the keyboard is', await controls.eval(`!!document.querySelector('.ov :focus-visible')`));
    await screen('tab');
    await controls.eval(`document.activeElement.blur()`);
    await mouse.click(play.x, play.y);
    await when((s) => !s.paused);
    const w = controlsWindow();
    const [x, y] = [w.x + w.width / 2, w.y + w.height / 3];
    const v = (await state()).volume;
    await mouse.to(x, y);
    mouse.wheel(-1);
    ok('the wheel changes the volume', await when((s) => s.volume < v), [v, (await state()).volume]);
    await mouse.click(x, y);
    ok('a click on the picture pauses', await when((s) => s.paused));
    await sleep(700); // longer than a double click
    await mouse.click(x, y);
    ok('another goes on', await when((s) => !s.paused));
    // Two clicks this far apart: a quick double click, and a slow one.
    for (const gap of [60, 330]) {
      const double = async () => {
        await sleep(900);
        await mouse.click(x, y);
        await sleep(gap - 60);
        await mouse.click(x, y);
      };
      await double();
      ok(`a double click (${gap} ms) goes full screen`, await when((s) => s.fullscreen));
      await sleep(400);
      ok('without pausing', !(await state()).paused);
      await double();
      ok('and back', await when((s) => !s.fullscreen));
      await sleep(400);
      ok('still playing', !(await state()).paused);
    }
    await sleep(900);
    await wake();
    const bar = await controls.eval(`(() => { const r = document.querySelector('.tl-track')?.getBoundingClientRect(); return r && [r.x, r.y + r.height / 2, r.width]; })()`);
    if (ok('there’s a timeline', bar)) {
      const o = controlsWindow();
      const spot = (f) => [o.x + bar[0] + bar[2] * f, o.y + bar[1]];
      await mouse.to(...spot(0.3));
      await sleep(900);
      await screen('preview');
      mouse.down();
      for (let f = 0.3; f < 0.7; f += 0.04) await mouse.to(...spot(f));
      await sleep(700);
      await screen('dragging');
      mouse.up();
      ok('dragging the timeline goes there', await when((s) => near(s.position, 180 * 0.69, 8)), (await state()).position);
    }
    await press('button[title^="Close"]');
    ok('Close closes the player', await gone());
    // The server has made no pictures of this one.
    await open('m-1');
    await previews('over the timeline are made of the film itself');
    await close();
  },

  // The player's window has no title bar. Everything one is for has to work without.
  async window() {
    await settings({ fullscreen: false });
    dragWhole();
    await open('m-2');
    const video = () => mpvWindows()[0];
    const place = () => (({ x, y, width, height }) => [x, y, width, height])(video());
    const same = (a, b, by = 2) => a.every((v, i) => near(v, b[i], by));
    /** The controls lie exactly over the picture. */
    const over = () => (([a, b]) => same([a.x, a.y, a.width, a.height], [b.x, b.y, b.width, b.height], 1))([inside(video()), controlsWindow()]);
    const settled = () => until(over, 1500);
    ok('they go when the mouse rests', await controls.until(`!!document.querySelector('.ov.idle')`, 8000));
    await wake();
    ok('and come back when it moves', await controls.eval(`!!document.querySelector('.ov.show')`));
    await screen('window');
    const [w, i] = [video(), inside(video())];
    ok('there’s no title bar: the picture begins at the window’s edge', i.y - w.y <= 2, { above: i.y - w.y, left: i.x - w.x, right: w.x + w.width - i.x - i.width, below: w.y + w.height - i.y - i.height });
    ok('and the controls are all over it', over());
    const signs = await controls.eval(`[...document.querySelectorAll('.ov-win button')].map((b) => { const r = b.getBoundingClientRect(); return [b.title, innerWidth - r.right, r.y, r.width, r.height]; })`);
    ok('its buttons are at the upper right', String(signs) === 'Minimize,92,0,46,64,Maximize,46,0,46,64,Close,0,0,46,64', signs);
    const sign = (title) => at(`.ov-win button[title="${title}"]`);
    for (const title of ['Close', 'Maximize']) {
      const b = await sign(title);
      await mouse.to(b.x, b.y);
      await sleep(500);
      await screen(`over-${title.toLowerCase()}`);
    }

    /** A place on the strip along the top, clear of what's on it. */
    const strip = () => [inside(video()).x + inside(video()).width / 2, inside(video()).y + 30];
    let was = place();
    let how = await mouse.drag(strip(), [140, 90], video(), controlsWindow());
    // It has hold of the window once it has gone 4 points, and Windows takes over from wherever it is by then.
    const late = 12;
    ok('its top moves it', same(place(), [was[0] + 140, was[1] + 90, was[2], was[3]], late) && (await settled()), [was, place()]);
    say(`     the controls were ${how}`);
    ok('with the keyboard back on the controls', await until(() => front().hwnd === controlsWindow().hwnd, 1000), front());
    await mouse.drag(strip(), [-140, -90], video(), controlsWindow());
    was = place();
    await mouse.click(...strip());
    await mouse.to(strip()[0] + 200, strip()[1] + 200);
    await sleep(300);
    ok('a click there does nothing', same(place(), was, 0) && !(await state()).paused);

    const double = async () => {
      await sleep(700);
      await mouse.click(...strip());
      await mouse.click(...strip());
      await sleep(900);
    };
    await double();
    const [m, o] = [inside(video()), controlsWindow()];
    ok('a double click there makes it as large as it goes', isMaximized(video()) && m.x === 0 && m.y === 0 && m.width === 1920 && m.height > 1000 && m.height < 1080, m);
    ok('with the controls', await settled(), [o.x, o.y, o.width, o.height]);
    ok('whose button now says Restore', await controls.until(`document.querySelectorAll('.ov-win button')[1].title === 'Restore'`, 1500));
    await wake();
    await screen('maximized');
    await double();
    ok('another gives it its size back', !isMaximized(video()) && same(place(), was) && (await settled()), [was, place()]);
    await wake();
    await press('.ov-win button[title="Maximize"]');
    ok('so does its button', await until(() => isMaximized(video()), 2000));
    await sleep(600);
    how = await mouse.drag(strip(), [60, 260], video(), controlsWindow());
    ok('dragged down it’s a window again, under the mouse', !isMaximized(video()) && same(place().slice(2), was.slice(2), 4) && place()[1] > 100 && (await settled()), [was, place()]);
    await screen('dragged-down');

    // Its edges: Windows has them outside the picture, or, before Windows 11, nowhere. mpv keeps the picture's shape,
    // so what isn't held follows: the side that's pulled goes with the mouse, and the one across from it stays.
    const edge = async (name, from, by, pulled, stays) => {
      await wake();
      const sides = () => (([x, y, w, h]) => ({ left: x, top: y, right: x + w, bottom: y + h }))(place());
      const before = sides();
      const seen = await mouse.drag(from(inside(video()), video()), by, video(), controlsWindow());
      const after = sides();
      const shift = pulled === 'top' || pulled === 'bottom' ? by[1] : by[0];
      const { width, height } = inside(video());
      ok(`${name} sizes it`, near(after[pulled] - before[pulled], shift, late) && stays.every((s) => near(after[s], before[s], 1)) && near(width / height, 16 / 9, 0.01) && (await settled()), [before, after]);
      return seen;
    };
    const out = (a, b) => (a === b ? 2 : -4);
    how = await edge('its upper edge', (p) => [p.x + p.width / 2, p.y + 2], [0, 50], 'top', ['bottom']);
    say(`     the controls were ${how}`);
    await edge('its upper left corner', (p) => [p.x + 3, p.y + 2], [60, 30], 'left', ['right', 'bottom']);
    await edge('its upper right corner', (p) => [p.x + p.width - 4, p.y + 2], [-60, 30], 'right', ['left', 'bottom']);
    await edge('its left edge', (p, a) => [p.x + out(p.x, a.x), p.y + p.height / 2], [40, 0], 'left', ['right']);
    await edge('its right edge', (p, a) => [p.x + p.width - out(p.x + p.width, a.x + a.width), p.y + p.height / 2], [-40, 0], 'right', ['left']);
    await edge('its lower edge', (p, a) => [p.x + p.width / 2, p.y + p.height - out(p.y + p.height, a.y + a.height)], [0, -40], 'bottom', ['top']);
    await edge('its lower right corner', (p, a) => [p.x + p.width - out(p.x + p.width, a.x + a.width), p.y + p.height - out(p.y + p.height, a.y + a.height)], [40, 22], 'right', ['left', 'top']);

    // The button may be up again before Windows has the mouse. Then nothing must hang on it.
    was = place();
    await mouse.to(strip()[0], inside(video()).y + 2);
    await controls.eval(`window.marquee.overlay.cmd({ type: 'grab', by: 'n' })`);
    await sleep(100);
    await mouse.to(...strip());
    await sleep(300);
    ok('it doesn’t hang on a mouse that has let go', same(place(), was, 0), [was, place()]);

    await wake();
    await press('.ov-win button[title="Minimize"]');
    ok('Minimize puts it away', await until(() => isMinimized(video()), 2000));
    await sleep(500);
    ok('its controls too', !controlsWindow());
    await screen('minimized');
    restore(video());
    ok('and it comes back as it was', (await until(() => !isMinimized(video()) && controlsWindow(), 2000)) && (await until(() => same(place(), was), 1000)) && (await settled()), [was, place()]);
    ok('with the keyboard on the controls', await until(() => front().hwnd === controlsWindow()?.hwnd, 2000), front());

    // Its menu.
    const others = () => windows().filter((x) => x.pid === controlsWindow()?.pid && x.hwnd !== controlsWindow().hwnd && x.hwnd !== appWindow()?.hwnd);
    const had = others().length;
    const menu = async (name) => {
      const shown = await until(() => others().length > had, 2000);
      await sleep(300);
      await screen(name);
      await key('Escape');
      return shown && (await until(() => others().length === had, 2000));
    };
    await wake();
    await mouse.rightClick(...strip());
    ok('a right click there shows the window’s menu, and Esc closes only that', (await menu('menu')) && video(), others());
    await sleep(500);
    await mouse.rightClick(...strip());
    await until(() => others().length > had, 2000);
    for (const k of ['ArrowDown', 'ArrowDown', 'Enter']) await key(k);
    ok('what’s chosen there happens', await until(() => isMaximized(video()), 2000));
    await sleep(500);
    await double();
    await key('Alt+Space');
    ok('Alt and Space show it too', (await menu('alt-space')) && video());
    await sleep(300);

    // Windows' keys for a window.
    const back = () => until(() => front().hwnd === controlsWindow()?.hwnd, 2000);
    await key('Win+ArrowUp', 60, 150);
    ok('the Windows key and ↑ make it as large as it goes', (await until(() => isMaximized(video()), 2000)) && (await settled()) && (await back()), front());
    await key('Win+ArrowDown', 60, 150);
    ok('and ↓ gives it its size back', (await until(() => !isMaximized(video()) && !isMinimized(video()), 2000)) && (await settled()) && (await back()), front());
    was = place();
    await key('Win+ArrowLeft', 60, 150);
    ok('← puts it on the left half', (await until(() => near(inside(video()).width, 960, 12) && near(inside(video()).x, 0, 12), 2000)) && (await settled()), [was, place()]);
    await sleep(700);
    await screen('left-half');
    if (front().hwnd !== controlsWindow().hwnd) await key('Escape'); // Windows offers what goes beside it
    ok('with the keyboard back on the controls', await back(), front());
    await key('Win+ArrowRight', 60, 150);
    ok('and → brings it back from there', (await until(() => same(place(), was), 2000)) && (await settled()) && (await back()), [was, place()]);

    was = place();
    await mouse.drag(strip(), [-strip()[0], 300], video(), controlsWindow());
    await sleep(900);
    ok('at the side of the screen it takes half of it', near(inside(video()).width, 960, 12) && inside(video()).height > 1000 && (await settled()), [was, place()]);
    await key('Escape'); // Windows offers what goes beside it
    await sleep(500);
    await wake();
    await screen('beside');
    await controls.eval(`window.marquee.overlay.cmd({ type: 'fullscreen' })`);
    ok('it goes full screen from there', await when((s) => s.fullscreen));
    await sleep(900);
    await wake();
    ok('without its buttons', await controls.eval(`!document.querySelector('.ov-win, .ov-edge, .ov-drag')`));
    await screen('full');
    await key('f');
    ok('and back', await when((s) => !s.fullscreen));
    await sleep(900);
    ok('the controls with it', await settled());

    // The controls are all there is to close it by, so they have to come back from anything. Nothing may look into the
    // page meanwhile: one that hangs is given up only once nobody does. It's noticed by what it doesn't do with the
    // mouse, after 16 s; a crash is noticed at once, unless another program has hold of the page's line to the app.
    const stops = () => appSaid().split('controls stopped').length;
    for (const [what, within, ...how] of [['crash', 3000, 'Page.crash'], ['hang', 40_000, 'Runtime.evaluate', { expression: 'for (;;);' }]]) {
      const [t, before, w] = [Date.now(), stops(), controlsWindow()];
      void controls.send(...how).catch(() => undefined);
      await sleep(300);
      controls.close();
      const noticed = await until(async () => (await mouse.to(w.x + w.width / 2 + (Date.now() % 40), w.y + w.height / 3), stops() > before && Date.now() - t), within, 200);
      await sleep(1000);
      controls = noticed && (await page((url) => url.includes('#overlay'), 5000));
      if (!ok(`controls that ${what} come back`, controls && (await controls.until(`!!document.querySelector('.ov .ov-win')`, 5000)), noticed ? `noticed after ${(noticed / 1000).toFixed(1)} s` : 'never noticed')) throw new Error('There are no controls any more.');
    }
    await wake();
    await screen('after-a-crash');
    await press('.ov-win .close');
    ok('its Close closes the player', await gone());
    ok('the app is in front again', await inFront(), front());
    await open('m-2');
    await key('Alt+F4');
    ok('Alt+F4 closes the player, not only its controls', await gone());
    ok('and not the app', await inFront(), front());
  },

  async starting() {
    await open('m-2');
    await key('q');
    await ask('m-3');
    await plays('m-3 right after closing m-2');
    ok('a video started right after closing another one plays', await moving(1500), (await state()).title);
    ok('in a player of its own', pipes().length === 1 && mpvWindows().length === 1, pipes());
    await open('m-5');
    ok('one started while another plays takes its place', mpvWindows().length === 1 && pipes().length === 1, (await state()).title);
    await close();

    void ask('m-2');
    await ask('m-3');
    await plays('the second of two');
    ok('of two started at once the second plays, in one player', mpvWindows().length === 1 && pipes().length === 1 && (await app.eval('window.answered?.ok')), (await state()).title);
    await close();

    const bad = [];
    for (const ms of [0, 60, 150, 300, 500, 800, 1300, 2200]) {
      await ask('m-6');
      await sleep(ms);
      await app.eval('window.marquee.player.stop()');
      if (!(await gone())) bad.push(`after ${ms} ms it stayed`);
      const said = await until(() => app.eval('window.answered'), 3000);
      if (!said?.ok) bad.push(`after ${ms} ms: ${JSON.stringify(said)}`);
    }
    ok('it can be closed at any moment while it starts', !bad.length, bad);
    ok('the app is in front again', await inFront(), front());

    await ask('m-2', { startTicks: 300_000_000 });
    // The controls are slowed down, so that they surely aren't up yet, and asked how it's going before they listen.
    controls = await page((url) => url.includes('#overlay'), 5000);
    await controls.send('Emulation.setCPUThrottlingRate', { rate: 20 });
    await until(() => front()?.cls === 'mpv', 10_000, 5);
    await sleep(50); // Windows puts mpv's window in front a few milliseconds before mpv takes its keys
    const alone = !controlsWindow();
    await key('Space');
    await until(() => state().catch(() => undefined), 5000, 5);
    await controls.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await plays('m-2');
    const counted = await when((s) => s.paused, 2000);
    ok('a key pressed before the controls are up counts', counted, alone ? 'before them' : 'they were up by then');
    await close();
    if (!counted) fs.copyFileSync(path.join(OUT, 'mpv.log'), path.join(OUT, 'mpv-lost-key.log'));

    await open('m-6');
    await moving(); // without a graphics card these machines are busy with the first pictures for a while
    const t = Date.now();
    closeWindow(mpvWindows()[0]);
    const off = await until(() => !mpvWindows().length && Date.now() - t, 5000, 10);
    ok('the window’s own close button closes the player at once', off && off < 1000, `${off} ms`);
    ok('and mpv ends', await gone());
    ok('the app is in front again', await inFront(), front());
    ok('and says nothing about it', !(await message()), await message());

    // From the page, so that it can be tried again.
    await app.click('.hero-body.on .btn.primary');
    await app.eval('(window.answered = { ok: true }, true)');
    await plays('the first title');
    await cmd({ type: 'seek', to: 100 });
    await when((s) => s.position > 100.5);
    process.kill(mpvWindows()[0].pid);
    ok('when mpv breaks down the app says so', await until(async () => /stopped unexpectedly/.test(await message()), 5000), await message());
    ok('and is in front', await inFront(), front());
    await sleep(500);
    await screen('broke-down');
    await app.eval(`document.querySelector('.toast button').click()`);
    await plays('the same again');
    // (From the key frame before it.)
    ok('Try Again goes on from there', near((await state()).position, 97, 10), (await state()).position);
    await close();

    await mock('junk=m-4');
    await ask('m-4');
    const said = await until(() => app.eval('window.answered'), 20_000);
    ok('a file that can’t be played: the player closes, with a reason', said && !said.ok && /couldn’t be/.test(said.error) && (await gone()), said);
    await mock();
  },

  async skipping() {
    await settings({ skip: { Commercial: 'auto' }, autoplayNext: true, fullscreen: true });
    await ask('s-1-s1-e3', { startTicks: 0 });
    await plays('s-1-s1-e3');
    const pid = mpvWindows()[0].pid;
    ok('it opens in full screen when Settings says so', (await state()).fullscreen);
    ok('a recap has a button', await when((s) => s.prompt?.label === 'Skip Recap'), (await state()).prompt);
    await sleep(600);
    await screen('skip');
    await key('Enter');
    ok('Enter skips it', await when((s) => s.position >= 5 && s.prompt?.label === 'Skip Intro'), (await state()).position);
    await sleep(500);
    await press('.prompt');
    ok('a click skips the intro', await when((s) => s.position >= 20 && !s.prompt), (await state()).position);
    await cmd({ type: 'seek', to: 58 });
    ok('commercials are skipped by themselves, as set', await when((s) => s.position >= 75 && s.notice?.text === 'Skipped Commercial', 6000), [(await state()).position, (await state()).notice]);
    const before = (await state()).title + (await state()).subtitle;
    await cmd({ type: 'seek', to: 151 });
    ok('in the credits Up Next comes', await when((s) => s.prompt?.kind === 'next'), (await state()).prompt);
    await sleep(1200);
    await screen('up-next');
    await press('.upnext-play');
    await sleep(150);
    await screen('next-opening');
    ok('a click plays the next episode', await when((s) => s.title + s.subtitle !== before && !s.opening && s.position > 0, 15_000), (await state()).subtitle);
    ok('in the same player, still in full screen', mpvWindows()[0]?.pid === pid && (await state()).fullscreen);
    await sleep(800);
    await screen('next-playing');
    await cmd({ type: 'seek', to: 151 });
    await when((s) => s.prompt?.kind === 'next');
    await sleep(500);
    await press('button[title="Cancel Up Next"]');
    ok('Up Next can be sent away', await when((s) => !s.prompt));
    await cmd({ type: 'seek', to: 176 });
    const t = Date.now();
    // Without a graphics card the last of it can play in slow motion, once the sound is over (see `silent`).
    ok('and then the player closes at the end', await gone(25_000), `${Date.now() - t} ms`);
    ok('the app is in front again', await inFront(), front());

    await open('s-1-s1-e3', { startTicks: 1_730_000_000 });
    const was = (await state()).subtitle;
    ok('left alone, the next episode follows by itself', await when((s) => s.subtitle !== was && !s.opening && s.position > 0, 20_000), (await state()).subtitle);
    ok('from its beginning', (await state()).position < 6, (await state()).position);
    await key('Shift+ArrowRight');
    await sleep(500);
    await close();
    // Nobody has marked these for the server. Their chapters say what they are.
    await open('s-2-s1-e2', { startTicks: 0 });
    ok('a chapter called Opening has Skip Intro', await when((s) => s.prompt?.label === 'Skip Intro', 6000), [(await state()).prompt, (await state()).chapterNames]);
    await key('Enter');
    ok('which goes to the next chapter', await when((s) => s.position >= 20 && !s.prompt), (await state()).position);
    await cmd({ type: 'seek', to: 151 });
    ok('the one called Ending has Skip Credits', await when((s) => s.prompt?.label === 'Skip Credits'), (await state()).prompt);
    await press('.prompt');
    ok('and over the preview at the end comes Up Next', await when((s) => s.position >= 165 && s.prompt?.kind === 'next'), [(await state()).position, (await state()).prompt]);
    await close();
    // Nor are the chapters of these named. One as long as a song is in all of them.
    await open('s-3-s1-e2', { startTicks: 0 });
    ok('one that’s as long as a song in every episode has it too', await when((s) => s.prompt?.label === 'Skip Intro', 9000), [(await state()).position, (await state()).prompt]);
    await key('Enter');
    ok('up to where it ends', await when((s) => s.position >= 90 && !s.prompt), (await state()).position);
    // How large and how high subtitles are is this show's, with the player going straight on to something else as well.
    const look = async () => [await (await mpv()).get('sub-scale'), (await state()).props['sub-scale'], (await state()).props['sub-pos'], (await state()).ofShow];
    await cmd({ type: 'set', prop: 'sub-scale', value: 1.5 });
    await cmd({ type: 'set', prop: 'sub-pos', value: 90 });
    await sleep(400);
    ok('a show’s subtitles are made larger', String(await look()) === '1.5,1.5,90,true', await look());
    await open('m-3', { startTicks: 0 });
    ok('a movie’s aren’t', String(await look()) === '1,1,100,false', await look());
    await open('s-3-s1-e1', { startTicks: 0 });
    ok('another episode’s are', String(await look()) === '1.5,1.5,90,true', await look());
    await close();
    await mock('fail=/MediaSegments');
    await open('s-1-s1-e4', { startTicks: 50_000_000 });
    await mock();
    ok('a server that couldn’t say what’s marked is asked again', await when((s) => s.prompt?.label === 'Skip Intro', 9000), [(await state()).position, (await state()).prompt]);
    await close();
    ok('the server heard of each', ['s-1-s1-e3', 's-1-s1-e4'].every((id) => told(new RegExp(`Start +item=${id}`)).length && told(new RegExp(`Stopped +item=${id}`)).length), told(/Start|Stopped/).slice(-8));
    await settings({ skip: {}, fullscreen: false });
  },

  async quality() {
    /** Has the server make its smaller one first: these machines have enough to do with playing it. */
    const ready = async (id, bitrate, height) => {
      const t = Date.now();
      const DeviceProfile = { CodecProfiles: [{ Type: 'Video', Conditions: [{ Condition: 'LessThanEqual', Property: 'Height', Value: String(height) }] }] };
      const headers = { Authorization: `MediaBrowser Token="${await app.eval('window.marquee.session.get().then((s) => s.token)')}"` };
      const asked = await fetch(`http://${SERVER}/Items/${id}/PlaybackInfo`, { method: 'POST', headers, body: JSON.stringify({ MaxStreamingBitrate: bitrate, DeviceProfile }) });
      const made = (await asked.json()).MediaSources[0].TranscodingUrl;
      ok(`the server makes a ${height}p one`, made && (await fetch(`http://${SERVER}${made}`)).ok, `${Date.now() - t} ms`);
    };
    /** Opens the sheet's page with the mouse, or finds it open. */
    const list = async () => {
      if (await controls.eval(`document.querySelector('.sheet-title')?.innerText === 'Quality'`)) return;
      await wake();
      await press('button[title="Audio & Video"]');
      await controls.until(`!!document.querySelector('.sheet .seg.big')`, 2000);
      await sleep(500);
      await press('.sheet .seg.big button:last-of-type');
      await sleep(500);
      await press('.sheet .row-btn');
      await controls.until(`document.querySelector('.sheet-title')?.innerText === 'Quality'`, 2000);
      await sleep(500);
    };
    const option = (name) => controls.eval(`[...document.querySelectorAll('.sheet .opt')].findIndex((o) => o.querySelector('.opt-main').innerText === '${name}') + 1`);
    const pick = async (name) => {
      await list();
      const n = await option(name);
      const { x, y } = await controls.eval(`(() => { const r = document.querySelectorAll('.sheet .opt')[${n} - 1].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      const w = controlsWindow();
      await mouse.click(w.x + x, w.y + y);
    };
    /** What plays now: its lines, and whether it's one that the server makes. */
    const plays = async (m) => {
      // While it opens there's no picture and no place yet.
      const [height, path, at] = await Promise.all(['height', 'path', 'time-pos'].map((p) => m.get(p).catch(() => undefined)));
      return { height, made: !!path?.includes('/hls/'), at };
    };
    // Another stream starts slowly on these machines: they have no graphics card.
    const goes = () => until(() => moving(), 10_000);
    /** Picks one and waits until it plays: from the same place, and playing on. */
    const change = async (m, name, height, made, ms = 20_000) => {
      const [from, t] = [(await state()).position, Date.now()];
      await pick(name);
      const now = await until(async () => ((p) => p.height === height && p.made === made && p.at > from && p)(await plays(m)), ms);
      ok(`${name} comes, from the same place`, now && now.at < from + 6 && (await goes()), [from, now ?? (await plays(m)), `${Date.now() - t} ms`]);
    };

    await ready('m-1', 1_500_000, 480);
    await open('m-1', { startTicks: 300_000_000 });
    const m = await mpv();
    ok('it plays as it is at first', (await state()).quality?.chosen === 'auto' && !(await plays(m)).made, [(await state()).quality, await plays(m)]);
    await list();
    await screen('quality');
    await change(m, '480p', 480, true);
    ok('the list says so', await controls.eval(`document.querySelector('.sheet .opt.on .opt-main')?.innerText === '480p'`));
    await screen('quality-480p');
    // What there is to choose from is still what the file has, and the lines come beside the video.
    const has = (await state()).tracks;
    ok('it keeps its sound and subtitles to choose from', has.filter((x) => x.type === 'audio').length > 1 && has.filter((x) => x.type === 'sub').length > 1, has.map((x) => `${x.type} ${x.selected ? 'on' : ''}`));
    await cmd({ type: 'seek', to: 60 });
    ok('a jump goes there', await until(async () => near(await m.get('time-pos'), 61, 1.5), 10_000), await m.get('time-pos'));
    ok('its subtitles show', await until(async () => (await m.get('sub-text'))?.length > 0, 15_000), await m.get('sub-text').catch((e) => e.message));
    await key('Escape');
    ok('Esc goes back from Quality to its tab', await controls.until(`!!document.querySelector('.sheet .seg.big') && !document.querySelector('.sheet-title')`, 2000));
    await key('Escape');
    ok('and then closes the sheet', await controls.until(`!document.querySelector('.sheet')`, 2000));
    await key('i');
    const says = await controls.until(`document.querySelector('.ov-stats')?.innerText.replace(/\\s+/g, ' ')`, 3000);
    ok('the statistics say what it is', /Converted by the server to 480p, at most 1.5 Mbps/.test(says), says);
    await key('i');
    await key('Space');
    await when((s) => s.paused);
    await pick('Original');
    ok('Original comes back while it’s paused', await until(async () => ((p) => p.height === 720 && !p.made)(await plays(m)), 15_000), await plays(m));
    ok('and stays paused', (await sleep(700), (await state()).paused && (await m.get('pause'))));
    ok('the server can stop converting', await until(() => told(/converter freed/).length, 5000));
    m.close();
    await close();

    await mock('convert=no');
    await open('m-2');
    const m2 = await mpv();
    await cmd({ type: 'quality', quality: 4_000_000 });
    ok('a server that can’t convert: it says so', await when((s) => /can’t convert/.test(s.notice?.text), 8000), (await state()).notice);
    ok('and it plays on as it is', !(await plays(m2)).made && (await state()).quality.chosen === 'original' && (await moving()), await plays(m2));
    m2.close();
    await close();

    // A line that's too slow for the film, which really takes 8 Mbit/s, and has room for the 4 of the smaller one: on a
    // machine that has too much to do it carries a good deal less than it says.
    await mock('file=m-4:big.mp4');
    await ready('m-4', 4_000_000, 720);
    // Its key frames are three seconds apart. What's resumed, or picked on the timeline and not loaded, begins at one.
    await mock('file=m-4:big.mp4&line=16000');
    await open('m-4', { startTicks: 41e7 });
    await cmd({ type: 'toggle-pause' });
    await when((s) => s.paused);
    const m4 = await mpv();
    const [resumed, played] = [await m4.get('time-pos'), (await state()).position];
    ok('resuming begins at the key frame before', resumed >= 38.9 && resumed < 40.9, [resumed, played]);
    const pressed = Date.now();
    await cmd({ type: 'seek', to: 83.5 });
    const there = await until(async () => !(await m4.get('seeking')) && ((t) => t > 70 && t)(await m4.get('time-pos')), 15_000);
    ok('and so does a place picked on the timeline', near(there, 81, 0.2), [there, `${Date.now() - pressed} ms`]);
    await cmd({ type: 'seek-rel', by: -10 });
    ok('ten seconds back are ten seconds', await until(async () => near(await m4.get('time-pos'), 71, 0.3), 15_000), await m4.get('time-pos'));
    m4.close();
    await close();

    await mock('file=m-4:big.mp4&line=6500');
    const t = Date.now();
    await open('m-4');
    const m3 = await mpv();
    ok('a slow line: the film plays as it is at first', !(await plays(m3)).made, await plays(m3));
    const less = await when((s) => s.quality?.now && s.notice, 60_000);
    ok('then it comes down by itself, and says so', less?.notice.text === 'Switching to 720p for your connection', [less?.notice, less?.quality.now, `${Date.now() - t} ms`]);
    // From here on it's about staying there. A busy machine makes that line slower than it says, and then it would
    // come down once more. It only goes up again at a jump, so more room doesn't change what's checked.
    await mock('file=m-4:big.mp4&line=16000');
    const now = await until(async () => ((p) => p.made && p.at > 0 && p)(await plays(m3)), 30_000);
    ok('the smaller one plays', now?.height === 720 && (await goes()), now);
    const from = (await state()).position;
    await sleep(10_000);
    const then = await state();
    ok('and goes on, at that quality', then.position - from > 6 && then.quality.now?.height === 720, [from, then.position, then.quality.now]);
    await wake();
    await screen('quality-auto');
    m3.close();
    await close();
    await mock();
  },

  async connection() {
    const watch = () => controls.eval(`(window.seen = [], window.marquee.overlay.onState((s) => { const now = s.status || (s.buffering ? 'waiting' : 'playing'); if (window.seen.at(-1) !== now) window.seen.push(now); }), true)`);
    const seen = () => controls.eval('window.seen');
    line('slow');
    await open('m-5');
    await watch();
    await sleep(7000);
    const s1 = await state();
    ok('a slow line loads ahead', s1.bufferedTo > s1.position + 5 && s1.bufferedTo < 170, [s1.position, s1.bufferedTo]);
    line('cut');
    await sleep(2500);
    line('slow');
    await sleep(6000);
    const s2 = await state();
    ok('a drop of a few seconds isn’t noticed', s2.bufferedTo > s1.bufferedTo + 5 && !(await seen()).includes('Reconnecting…') && !(await seen()).includes('waiting'), [await seen(), s1.bufferedTo, s2.bufferedTo]);

    // mpv tries again for a minute by itself. Not here, to see what comes after.
    const m = await mpv();
    await m.command('set_property', 'stream-lavf-o', 'reconnect_delay_max=1');
    m.close();
    await open('m-7');
    await watch();
    await sleep(2500);
    line('cut');
    const s3 = await when((s) => s.status === 'Reconnecting…', 40_000);
    ok('a longer one shows', s3, [await seen(), s3?.position, s3?.bufferedTo]);
    await sleep(1500);
    await screen('reconnecting');
    line('slow');
    ok('and the video goes on when the server is back', await when((s) => !s.status && s.position > s3.position + 1, 40_000), [s3?.position, (await state()).position]);
    ok('from where it was', near((await state()).position, s3.position, 6), [s3?.position, (await state()).position]);
    await sleep(500);
    await screen('reconnected');

    await open('m-8');
    await watch();
    await sleep(2500);
    line('stall');
    const s4 = await when((s) => s.status === 'Reconnecting…', 60_000);
    ok('one that goes quiet shows too', s4, [await seen(), s4?.position]);
    await cmd({ type: 'toggle-pause' });
    await cmd({ type: 'seek', to: 90 });
    line('on', { renew: true });
    ok('what’s pressed meanwhile happens when it’s back', await when((s) => !s.status && s.paused && near(s.position, 90, 1), 50_000), [(await state()).status, (await state()).paused, (await state()).position]);
    await cmd({ type: 'toggle-pause' });
    const t = Date.now();
    ok('and it goes on', await when((s) => s.position > 91.5, 15_000), `${Date.now() - t} ms`);
    await close();
    ok('the server hears of it again', await until(() => told(/Stopped +item=m-8/).length, 30_000), `${Date.now() - t} ms`);

    await mock('latency=1500');
    await ask('s-2-s1-e4', { preview: { title: 'A Slow One' } });
    controls = await page((url) => url.includes('#overlay'));
    ok('the player is there before the server has answered', await when((s) => s.loading && s.title === 'A Slow One', 1500));
    // Only a script is so quick that mpv's window isn't in front yet. It takes keys a moment later.
    await until(() => front().cls === 'mpv' || front().hwnd === controlsWindow()?.hwnd, 3000, 20);
    await sleep(300);
    await key('Space');
    await key('ArrowRight');
    await mock();
    await until(() => app.eval('!!window.answered?.ok'), 20_000);
    await sleep(500);
    ok('Pause and Forward pressed meanwhile count', (await state()).paused && near((await state()).position, 10, 1), [(await state()).paused, (await state()).position]);
    await key('Space');
    ok('Space plays it', await when((s) => !s.paused && s.position > 10.5, 5000));
    await close();

    line('cut');
    await ask('m-9');
    const said = await until(() => app.eval('window.answered'), 40_000);
    ok('without the server a video says so', said && !said.ok && /reach the server/.test(said.error), said);
    ok('and leaves nothing open', await gone());
    line('on');
  },

  async offline() {
    await go('Downloads');
    await screen('no-downloads');
    await app.eval(`Promise.all(['s-2-s1-e1', 's-2-s1-e2'].map((id) => window.marquee.downloads.start(id)))`);
    const done = () => app.eval(`window.marquee.downloads.info().then((d) => d.entries.filter((e) => e.state === 'done').length)`);
    ok('two episodes come down', await until(async () => (await done()) === 2, 40_000), await app.eval(`window.marquee.downloads.info().then((d) => d.entries.map((e) => [e.itemId, e.state, e.error]))`));
    await settings({ downloadSize: 720 });
    await app.eval(`window.marquee.downloads.start('m-4')`);
    ok('and a smaller copy, out of its pieces', await until(async () => (await done()) === 3, 40_000), await app.eval(`window.marquee.downloads.info().then((d) => d.entries.map((e) => [e.itemId, e.state, e.error]))`));
    await settings({ downloadSize: 'original' });
    await sleep(700);
    await screen('downloads');
    line('cut');
    await open('m-4', { startTicks: 1_000_000_000 });
    ok('the copy begins where it was left', near((await state()).position, 100, 5), (await state()).position);
    await cmd({ type: 'seek', to: 41.3 });
    ok('and jumps to any place', (await when((s) => near(s.position, 42, 1), 5000)) && (await moving()), (await state()).position);
    await close();
    const streams = told(/stream +item=s-2/).length;
    await open('s-2-s1-e1', { startTicks: 1_000_000_000 });
    ok('a downloaded one plays without the server', near((await state()).position, 100, 5), (await state()).position);
    ok('with its subtitles', await when((s) => s.tracks.filter((x) => x.type === 'sub').length === 3, 5000), (await state()).tracks.map((x) => x.src)); // mpv adds them one by one
    ok('and the next one is known', await when((s) => s.hasNext, 35_000));
    await sleep(400);
    await screen('offline');
    await previews('over the timeline are made of the downloaded file');
    const was = (await state()).subtitle;
    await cmd({ type: 'seek', to: 177 });
    ok('the next downloaded episode follows', await when((s) => s.subtitle !== was && !s.opening && s.position > 0, 20_000), (await state()).subtitle);
    await cmd({ type: 'seek', to: 60 });
    await when((s) => s.position > 60.5);
    await close();
    const place = await app.eval(`window.marquee.downloads.info().then((d) => { const e = d.entries.find((x) => x.itemId === 's-2-s1-e2'); return [e.positionTicks / 1e7, e.unsynced]; })`);
    ok('its place is kept here', near(place[0], 61, 2), place);
    line('on');
    await app.eval(`window.dispatchEvent(new Event('online'))`);
    ok('and told to the server once it’s back', await until(async () => !(await app.eval(`window.marquee.downloads.info().then((d) => d.entries.some((e) => e.unsynced))`)), 60_000));
    ok('nothing of them was streamed', told(/stream +item=s-2/).length === streams);
    await go('Home');
  },

  /** Several at once: episodes to download, with the mouse, and downloads to remove, with the keyboard. */
  async choosing() {
    const here = `document.querySelector('main:not([hidden])')`;
    const all = (what) => `[...${here}.querySelectorAll('${what}')]`;
    const inBar = (name) => `[...document.querySelectorAll('.select-bar button')].find((b) => b.innerText.trim() === '${name}' && !b.closest('.away'))`;
    /** What the bar says: how many, or what it asks. */
    const says = () => app.eval(`document.querySelector('.select-bar:not(.leaving) .select-now > :not(.away) b')?.innerText ?? ''`);
    const said = (words) => until(async () => (await says()) === words, 2000);
    const list = () => app.eval(`window.marquee.downloads.info().then((d) => d.entries.map((e) => e.itemId + (e.state === 'done' ? '' : ' ' + e.state)).sort().join(', '))`);
    await app.eval(`window.marquee.downloads.info().then((d) => window.marquee.downloads.remove(d.entries.map((e) => e.itemId)))`);
    await go('Shows');
    await click(`${all('.card')}.find((c) => c.innerText.includes('Starfall Academy'))`);
    ok('a show opens', await app.until(`${all('.episode')}.length === 6`, 8000));
    await sleep(1000);
    const row = (i) => `${all('.episode')}[${i}]`;
    const place = () => app.eval(`(() => { const r = ${row(0)}.getBoundingClientRect(); return [r.x, r.y + scrollY, r.width, r.height]; })()`);
    const was = await place();
    await click(`${all('.seasons-head button')}.find((b) => b.innerText.trim() === 'Select')`);
    ok('Select starts choosing', await said('Select episodes'), await says());
    await sleep(500);
    ok('and nothing moves', String(await place()) === String(was), [was, await place()]);
    await click(row(1));
    ok('a click chooses one', await said('1 episode'), await says());
    await holding('Shift', () => click(row(3)));
    ok('Shift and a click all up to there', await said('3 episodes'), await says());
    await sleep(400);
    await screen('choosing-episodes');
    await click(inBar('Download'));
    ok('they come down', await until(async () => (await list()) === 's-2-s1-e2, s-2-s1-e3, s-2-s1-e4', 40_000), await list());
    ok('and that ends it', (await says()) === '', await says());
    await go('Downloads');
    await holding('Ctrl', () => click(`${all('[role=button]')}.find((r) => r.innerText.includes('Fog Bank'))`));
    ok('Ctrl and a click start it with that one', await said('1 download'), await says());
    await key('Escape');
    ok('Esc ends it', await said(''), await says());
    ok('and stays on the page', await app.eval(`!!${here}.innerText.includes('Fog Bank')`));
    await click(`${all('button')}.find((b) => b.innerText.trim() === 'Select')`);
    await said('Select downloads');
    await key('Ctrl+a');
    ok('Ctrl+A chooses all', await said('3 downloads'), await says());
    await sleep(400);
    await screen('choosing-downloads');
    await key('Delete');
    ok('Delete asks first', await said('Remove 3 downloads?'), await says());
    await sleep(600);
    await screen('choosing-asks');
    await key('Enter');
    ok('Enter removes them', await until(async () => !(await list()), 5000), await list());
    // They leave the list at once, and the files go one after the other.
    const left = () => fs.readdirSync(path.join(PROFILE, 'saved'), { recursive: true });
    ok('and their files', await until(() => !left().length, 10_000), left());
    await sleep(700);
    await screen('choosing-removed');
    await go('Home');
  },

  async pages() {
    const buttons = await header();
    const dead = buttons.filter((b) => under(appWindow(), b.x, b.y) !== 1);
    ok('every button in the header takes a press', buttons.length > 6 && !dead.length, dead.map((b) => b.name));
    const gaps = buttons.slice(1).map((b, i) => [buttons[i].right, b.left]).sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
    ok('and the space between them moves the window', under(appWindow(), (gaps[0][0] + gaps[0][1]) / 2, buttons[0].y) === 2);
    await app.eval('window.scrollTo(0, 500)');
    await sleep(900);
    await screen('home-further-down');
    await app.eval('window.scrollTo(0, 0)');
    for (const name of ['Movies', 'Shows', 'Favorites', 'Search', 'Settings'])
      try {
        await go(name);
        await screen(`page-${name.toLowerCase().replace(' ', '-')}`);
      } catch (e) {
        say(`     ${e.message}`);
      }
    for (let i = 1; i < 4; i++) {
      await app.eval(`window.scrollTo(0, ${i * 800})`);
      await sleep(400);
      await screen(`settings-${i}`);
    }
    await go('Home');
    const wide = await app.eval('document.documentElement.scrollWidth - innerWidth');
    ok('nothing sticks out sideways', wide <= 0, wide);
  },

  async quitting() {
    await open('m-6', { startTicks: 700_000_000 });
    const from = (await state()).position;
    ok('it resumes at the key frame before', from > 57 && from < 72, from);
    await when((s) => s.position > from + 1);
    closeWindow(appWindow());
    ok('closing the app during a video quits it', await until(() => appGone(), 6000));
    ok('mpv goes with it', await gone(2000));
    const left = execFileSync('tasklist', ['/FI', 'IMAGENAME eq mpv.exe', '/NH']).toString();
    ok('nothing stays behind', !/mpv\.exe/i.test(left), left.trim());
    const last = told(/Stopped +item=m-6/).at(-1);
    ok('the server heard where it was', near(Number(/pos=([\d.]+)/.exec(last)?.[1]), from + 1, 3), last);
    const t = Date.now();
    app = await startApp();
    ok('it opens signed in', await app.until(`!!document.querySelector('.nav')`, 20_000), `${Date.now() - t} ms`);
    await sleep(2500);
    await screen('again');
  },
};

// ---------------------------------------------------------------- running them

const only = process.argv.slice(2);
begin();
fs.mkdirSync(path.join(PROFILE, 'saved'));
fs.writeFileSync(path.join(PROFILE, 'settings.json'), JSON.stringify({ downloadFolder: path.join(PROFILE, 'saved') }));
const names = only.length ? ['sign-in', ...only] : Object.keys(checks);
try {
  await startServer();
  await startLine();
  for (const name of names) {
    say(`\n${name}`);
    const t = Date.now();
    try {
      await checks[name]();
      ok('nothing went wrong in the pages', !errors.length, errors);
    } catch (e) {
      ok('it went to the end', false, e.stack);
      await screen(`${name}-failed`);
      // The next one starts with the player closed and everything as usual.
      line('on');
      await mock();
      await app?.eval('window.marquee.player.stop()').catch(() => undefined);
      await gone(4000);
    }
    errors.length = 0;
    say(`     ${((Date.now() - t) / 1000).toFixed(1)} s`);
    if (name === 'sign-in' && !(await app?.eval(`!!document.querySelector('.nav')`).catch(() => false))) break;
  }
} finally {
  await sleep(500);
  await stopAll();
}
finish();
