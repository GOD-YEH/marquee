// Runs the real Windows app, with the real mpv, against the fake server, and checks what a person
// would see and get. It uses the mouse, the keyboard and the whole screen, so leave the computer alone
// meanwhile (a few minutes). GitHub runs it for every change to the app (.github/workflows/windows.yml).
//
//   npm run fetch-mpv; npm run build; node tests/windows/check.mjs            all of it
//   node tests/windows/check.mjs keys mouse                                   some of it
//
// Pictures of the screen, the app's log and mpv's end up in check-windows/.
import fs from 'node:fs';
import path from 'node:path';
import { appGone, closeWindow, controlsWindow, front, key, line, mock, mouse, mpv, mpvWindows, OUT, page, PROFILE, screen, SERVER, sleep, startApp, startLine, startServer, stopAll, told, until, windows } from './app.mjs';

const lines = [];
let failed = 0;
function say(text) {
  lines.push(text);
  console.log(text);
}
function ok(what, value, more) {
  if (!value) failed++;
  say(`${value ? 'ok  ' : 'FAIL'} ${what}${more === undefined || more === '' ? '' : `  · ${typeof more === 'string' ? more : JSON.stringify(more)}`}`);
  return value;
}

// ---------------------------------------------------------------- the app and its player

/** The app's page, and the controls' page while a video is open. */
let app;
let controls;
const state = () => controls.eval('window.marquee.overlay.getState()');
const settings = (patch) => app.eval(`window.marquee.settings.set(${JSON.stringify(patch)}).then(() => true)`);
const near = (a, b, by) => Math.abs(a - b) <= by;
const pipes = () => fs.readdirSync('\\\\.\\pipe\\').filter((n) => n.startsWith('marquee-mpv-')).length;
const toast = () => app.eval(`[...document.querySelectorAll('.toast')].map((e) => e.innerText.replace(/\\n+/g, ' | ')).join(' + ')`);

/** Asks the page to play something, without waiting for it. */
const ask = (itemId, more = {}) =>
  app.eval(`(async () => {
    const session = await window.marquee.session.get();
    window.answered = undefined;
    window.marquee.player.play({ session, itemId: '${itemId}', ...${JSON.stringify(more)} }).then((r) => (window.answered = r));
  })()`);
/** Plays something and waits until its picture is there. */
async function open(itemId, more) {
  await ask(itemId, more);
  controls = await page((url) => url.includes('#overlay'));
  if (!(await until(async () => ((s) => !s.loading && !s.opening && s.position > 0)(await state()), 20_000))) throw new Error(`${itemId} didn’t play: ${JSON.stringify(await state())}`);
}
/** Waits until the player has gone altogether. */
const gone = (ms = 8000) => until(() => !mpvWindows().length && !pipes(), ms);
async function close() {
  if (!mpvWindows().length) return;
  await key('q');
  if (!(await gone())) throw new Error('The player didn’t close.');
}
/** Whether the video is moving. */
async function moving(ms = 900) {
  const a = (await state()).position;
  await sleep(ms);
  return (await state()).position - a > ms / 3000;
}
/** Where something in the controls is on the screen (its centre). */
async function at(selector) {
  const w = controlsWindow();
  const r = await controls.eval(`(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2, r.width, r.height]; })()`);
  if (!w || !r) throw new Error(`There’s no ${selector}.`);
  return { x: w.x + r[0], y: w.y + r[1], width: r[2], height: r[3] };
}
const button = (title) => at(`button[title^="${title}"]`);
/** Moves the mouse over the picture, so the controls come up. */
async function wake() {
  const w = controlsWindow();
  await mouse.to(w.x + w.width / 2, w.y + w.height / 3);
  await mouse.to(w.x + w.width / 2 + 12, w.y + w.height / 3 + 4);
  await controls.until(`!!document.querySelector('.ov.show')`, 2000);
  await sleep(350);
}

// ---------------------------------------------------------------- the checks

const checks = {
  async 'sign-in'() {
    const t = Date.now();
    app = await startApp();
    ok('the app opens on the sign-in page', await app.until(`!!document.querySelector('.login input')`, 20_000), `${Date.now() - t} ms`);
    await sleep(900);
    const w = windows().find((x) => x.title === 'Marquee');
    ok('its window is in front', w && front().hwnd === w.hwnd, front());
    await screen('sign-in');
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
    ok('it signs in', await app.until(`!!document.querySelector('.nav')`, 10_000));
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
    controls = await page((url) => url.includes('#overlay'));
    seen.controls = since();
    const first = await state();
    const art = await controls.until(`!!document.querySelector('.ov-art.on, .ov-art.had')`, 3000, 15);
    await screen('opening');
    ok('the controls are there before the picture, with the title', !!first.title, { title: first.title, opening: first.opening, loading: first.loading });
    ok('and its artwork', art);
    ok('it plays', await until(async () => ((s) => !s.opening && !s.loading && s.position > 0)(await state()), 20_000, 15));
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
    m.close();
    await close();
    ok('it closes', true);
    ok('the app is in front again', await until(() => front().title === 'Marquee', 3000), front());
    ok('nothing went wrong in the pages', !app.errors.length && !controls.errors.length, [...app.errors, ...controls.errors]);
    ok('the server heard that it stopped', told(/^.*Stopped/).length === 1, told(/Stopped/).at(-1));
    ok('every request signed in the new way', !told(/refused old/).length);
  },

  async keys() {
    await open('s-1-s1-e3');
    const s0 = await state();
    await key('Space');
    ok('Space pauses', await until(async () => (await state()).paused, 2000));
    await key('Space');
    ok('and goes on', await until(async () => !(await state()).paused, 2000));
    const jump = async (k, by) => {
      const from = (await state()).position;
      await key(k);
      const went = await until(async () => near((await state()).position - from, by, 3), 3000);
      ok(`${k} goes ${by} s`, went, [from, (await state()).position]);
      await sleep(500);
    };
    await jump('Shift+ArrowRight', 60);
    await jump('ArrowRight', 10);
    await jump('ArrowLeft', -10);
    await jump('Shift+ArrowLeft', -60);
    await key('ArrowDown');
    ok('Down turns the sound down', await until(async () => (await state()).volume === s0.volume - 5, 2000), (await state()).volume);
    await key('m');
    ok('M mutes', await until(async () => (await state()).muted, 2000));
    await key('m');
    ok('and brings the sound back', await until(async () => !(await state()).muted, 2000));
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
    ok('X moves the subtitles', await until(async () => (await state()).props['sub-delay'] === 0.1, 2000));
    await key('i');
    await sleep(900);
    await screen('statistics');
    await key('i');
    await key('f');
    ok('F goes full screen', await until(async () => (await state()).fullscreen, 3000));
    await sleep(900);
    const [video, over] = [mpvWindows()[0], controlsWindow()];
    ok('over the whole screen, controls too', video.x === 0 && video.y === 0 && over.width === video.width && over.height === video.height, [video.width, video.height, over.width, over.height]);
    await wake();
    await screen('full-screen');
    await key('Escape');
    ok('Esc leaves full screen first', (await until(async () => !(await state()).fullscreen, 3000)) && mpvWindows().length === 1);
    await sleep(700);
    await key('Escape');
    ok('then closes the player', await gone());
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
    ok('the button pauses', await until(async () => (await state()).paused, 2000));
    ok('and keeps no ring around it', await controls.eval(`document.activeElement === document.body`));
    await key('Tab');
    await sleep(300);
    ok('Tab shows where the keyboard is', await controls.eval(`!!document.querySelector('.ov :focus-visible')`));
    await screen('tab');
    await controls.eval(`document.activeElement.blur()`);
    await mouse.click(play.x, play.y);
    await until(async () => !(await state()).paused, 2000);
    const w = controlsWindow();
    const [x, y] = [w.x + w.width / 2, w.y + w.height / 3];
    const v = (await state()).volume;
    await mouse.to(x, y);
    mouse.wheel(-1);
    ok('the wheel changes the volume', await until(async () => (await state()).volume < v, 2000), [v, (await state()).volume]);
    await mouse.click(x, y);
    ok('a click on the picture pauses', await until(async () => (await state()).paused, 2000));
    await mouse.click(x, y);
    await until(async () => !(await state()).paused, 2000);
    await sleep(500);
    mouse.down(), mouse.up(), await sleep(60), mouse.down(), mouse.up();
    ok('a double click goes full screen', await until(async () => (await state()).fullscreen, 3000));
    ok('without pausing', !(await state()).paused);
    await sleep(900);
    mouse.down(), mouse.up(), await sleep(60), mouse.down(), mouse.up();
    ok('and back', await until(async () => !(await state()).fullscreen, 3000));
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
      ok('dragging the timeline goes there', await until(async () => near((await state()).position, 180 * 0.69, 8), 3000), (await state()).position);
    }
    const x0 = await button('Close');
    await mouse.click(x0.x, x0.y);
    ok('Close closes the player', await gone());
  },
};

// ---------------------------------------------------------------- running them

const only = process.argv.slice(2);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.join(PROFILE, 'saved'));
fs.writeFileSync(path.join(PROFILE, 'settings.json'), JSON.stringify({ downloadFolder: path.join(PROFILE, 'saved') }));
const names = Object.keys(checks).filter((n) => n === 'sign-in' || !only.length || only.includes(n));
try {
  await startServer();
  await startLine();
  for (const name of names) {
    say(`\n${name}`);
    const t = Date.now();
    try {
      await checks[name]();
    } catch (e) {
      ok('it went to the end', false, e.stack);
      await screen(`${name}-failed`);
      // The next one starts with the player closed.
      await app?.eval('window.marquee.player.stop()').catch(() => undefined);
      await gone(4000);
    }
    say(`     ${((Date.now() - t) / 1000).toFixed(1)} s`);
    if (name === 'sign-in' && !(await app?.eval(`!!document.querySelector('.nav')`).catch(() => false))) break;
  }
} finally {
  await sleep(500);
  await stopAll();
}
say(`\n${failed ? `${failed} failed` : 'All fine'}`);
fs.writeFileSync(path.join(OUT, 'report.txt'), lines.join('\n'));
process.exit(failed ? 1 : 0);
