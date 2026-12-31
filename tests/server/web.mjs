// The web version (npm run web:build) in Chrome with a real Jellyfin server, as someone would use it: with a mouse and
// a keyboard, from the sign-in page on. start.mjs starts the server first.
//
// Pictures and a report end up in check-server/.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DEBUG_PORT, errors, finish, ok, OUT, page, PROFILE, ROOT, running, say, sleep, stopAll, until } from '../support/run.mjs';

const real = JSON.parse(fs.readFileSync(process.env.MARQUEE_SERVER || path.join(ROOT, 'check-server/server.json'), 'utf8'));
const WEB = 'http://localhost:4174/';
const CHROME = process.env.CHROME || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
fs.mkdirSync(OUT, { recursive: true });
const start = (what, ...args) => running.push(spawn(what, args, { cwd: ROOT, stdio: ['ignore', 'ignore', fs.openSync(path.join(OUT, 'web.log'), 'a')] }));

let p;
/** What went over the network and wasn't well, "404 /MediaSegments/…". */
const refused = [];
/** The lists of the pieces of videos that the server converts. */
const converted = [];
async function open() {
  start(process.execPath, 'node_modules/vite/bin/vite.js', 'preview', '--config', 'vite.web.config.ts', '--port', '4174', '--strictPort');
  if (!(await until(async () => (await fetch(WEB)).ok, 20_000))) throw new Error('The web version isn’t there: npm run web:build');
  start(CHROME, '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${PROFILE}`, '--window-size=1440,900', '--no-first-run', '--no-default-browser-check', '--mute-audio', WEB);
  p = await page(() => true, 30_000, WEB);
  await p.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await p.send('Emulation.setFocusEmulationEnabled', { enabled: true });
}

// ---------------------------------------------------------------- hands and eyes

const MAIN = `[...document.querySelectorAll('main.screen')].find((m) => !m.hidden)`;
/** The first thing `selector` finds whose words, or its name, have `text` in them. */
const thing = (selector, text = '') =>
  `[...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => !x.closest('[hidden]') && x.getClientRects().length && [x.innerText, x.ariaLabel, x.title].join(' ').includes(${JSON.stringify(text)}))`;
const see = (selector, text, ms = 10_000) => p.until(`!!${thing(selector, text)}`, ms);
const mouse = (type, x, y, more = {}) => p.send('Input.dispatchMouseEvent', { type, x, y, ...more });
/** Clicks in the middle of it, once it's there and stands still. */
async function click(selector, text = '', { button = 'left' } = {}) {
  const it = thing(selector, text);
  const at = () => p.eval(`(() => { const r = ${it}?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  let last;
  const still = await until(async () => {
    const now = await at();
    if (!now || !last) await p.eval(`${it}?.scrollIntoView({ block: 'center', inline: 'nearest' }), true`);
    const same = now && last && now[0] === last[0] && now[1] === last[1];
    last = now;
    return same && now;
  }, 10_000, 60);
  if (!still) throw new Error(`There’s no ${selector} with “${text}”.`);
  const [x, y] = still;
  await mouse('mouseMoved', x, y);
  await mouse('mousePressed', x, y, { button, clickCount: 1 });
  await mouse('mouseReleased', x, y, { button, clickCount: 1 });
}
const KEYS = { Enter: 13, Escape: 27, n: 78, F10: 121 };
async function key(name, modifiers = 0) {
  const text = name === 'Enter' ? '\r' : name.length === 1 ? name : undefined;
  for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: name, code: name.length === 1 ? `Key${name.toUpperCase()}` : name, windowsVirtualKeyCode: KEYS[name], modifiers, ...(type === 'keyDown' && { text }) });
}
let pictures = 0;
async function shot(name) {
  const { data } = await p.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
  fs.writeFileSync(path.join(OUT, `web-${String(++pictures).padStart(2, '0')}-${name}.jpg`), Buffer.from(data, 'base64'));
}

const state = () => p.eval('window.marquee.overlay.getState()');
const video = `document.querySelector('.web-player video')`;
/** The picture moves on from `from` seconds. */
const plays = async (from = 0, ms = 30_000) => !!(await until(async () => {
  const s = await state();
  return s.position > from + 1 && !s.loading && !s.buffering && (await p.eval(`${video}.videoWidth > 0`));
}, ms));
const seconds = async () => Math.round((await state()).position);
const close = async () => {
  await mouse('mouseMoved', 700 + Math.random() * 20, 400);
  await click('.ov-close');
  return p.until(`!document.querySelector('.web-player')`);
};
/** Opens the player's panel, and a page of it. */
const panel = async (tab) => {
  await mouse('mouseMoved', 700 + Math.random() * 20, 400);
  if (!(await p.eval(`!!document.querySelector('.sheet')`))) await click('.ov button', 'Audio & Video');
  await click('.sheet .seg.big button', tab);
};
/** Closes the panel, from however far in. */
const shut = () => until(async () => !(await p.eval(`!!document.querySelector('.sheet')`)) || void (await key('Escape')), 5000, 400);
const home = async () => {
  await click('.nav button, .nav a', 'Home');
  await see('h2', 'Libraries');
};
/** Opens its page from its library: on Home a card may play at once, or be a new show's last episode. */
const title = async (name, library = 'Movies') => {
  await click('.nav button, .nav a', library);
  await see('main h1', library);
  await click('.card', name);
  await see('.detail .btn.primary');
};
/** The film plays; it's opened when nothing does yet, so each check works by itself. */
const filmPlays = async () => {
  if (await p.eval(`!!document.querySelector('.web-player')`)) return;
  await title('Northbound');
  await click('.detail .btn.primary');
  await plays();
};
const row = `[...(${MAIN})?.querySelectorAll('section.row') ?? []].find((s) => s.querySelector('h2')?.innerText.includes('Continue Watching'))`;
const cards = () => p.eval(`[...(${row}?.querySelectorAll('.card') ?? [])].map((c) => c.getAttribute('aria-label'))`);
const row_is = (...want) => until(async () => {
  const is = await cards();
  return is.length === want.length && want.every((w, i) => is[i].startsWith(w)) && is;
}, 10_000);

// ---------------------------------------------------------------- the checks

const checks = {
  async 'signing in'() {
    await see('.login input');
    await p.type(real.url.replace('http://', ''));
    await key('Enter');
    ok('the server is found, and shows who may sign in', await see('.login-person', real.people.web.name));
    ok('somebody hidden isn’t among them', !(await p.eval(`!!${thing('.login-person', real.people.api.name)}`)));
    await click('.login-person', real.people.web.name);
    await see('input[type=password]');
    await sleep(400);
    await p.type('wrong');
    await key('Enter');
    ok('a wrong password is said to be one', await see('.form-error', 'don’t match'));
    await p.type(real.people.web.password);
    await key('Enter');
    ok('the right one opens Home', await see('.nav', 'Home'));
  },

  async 'Home'() {
    for (const name of ['Recently Added in Movies', 'Recently Added in Shows', 'Libraries']) ok(name, await see('h2', name));
    ok('nothing to continue yet', !(await p.eval(`!!(${row})`)));
    ok('every picture in sight has come', await p.until(`(() => { const all = [...(${MAIN}).querySelectorAll('img')].filter((x) => { const r = x.getBoundingClientRect(); return r.width && r.top < innerHeight && r.left < innerWidth && r.bottom > 0; }); return all.length > 3 && all.every((x) => x.complete && x.naturalWidth > 0); })()`));
    await shot('home');
  },

  async 'a film'() {
    await title('Northbound');
    ok('its page says what it is', (await see('main', 'A cartographer follows')) && (await see('main', 'Ava Chen')) && (await see('main', 'PG-13')));
    await sleep(600);
    await shot('film');
    await click('.detail .btn.primary', 'Play');
    ok('it plays', await plays(), await state().then((s) => [s.position, s.status, s.title]));
    const s = await state();
    ok('its name and its length', s.title === 'Northbound' && Math.abs(s.duration - 360) < 1, [s.title, s.duration]);
    ok('its chapters and the server’s pictures for the timeline', s.chapters.length === 3 && !!s.trickplay, [s.chapterNames, s.trickplay?.width]);
    ok('its tracks', s.tracks.filter((x) => x.type === 'audio').length === 2 && s.tracks.filter((x) => x.type === 'sub').length === 4, s.tracks.map((x) => `${x.type} ${x.lang}`));
    say(`     ${s.quality.file}; ${(await p.eval(`${video}.currentSrc`)).replace(/\?.*/, '').slice(0, 90)}`);
  },

  async 'its subtitles'() {
    const line = () => p.eval(`[...document.querySelectorAll('.web-sub-line')].map((x) => x.innerText).join(' ')`);
    await filmPlays();
    await panel('Subtitles');
    await sleep(500);
    await shot('subtitles');
    for (const [name, words] of [['Chinese', /[一-鿿]/], ['German', /^\(DE\) /]]) {
      await click('.sheet .opt', name);
      ok(`${name} ones are drawn`, await until(async () => words.test(await line()), 15_000), await line());
    }
    await click('.sheet .opt', 'Off');
    ok('and off is off', await until(async () => !(await line())));
    await shut();
  },

  async 'the other sound track'() {
    await filmPlays();
    const at = await seconds();
    await panel('Audio');
    await click('.sheet .opt', 'French');
    ok('it’s what plays, from the same place', (await until(async () => (await state()).tracks.some((x) => x.type === 'audio' && /^fr[ae]$/.test(x.lang) && x.selected))) && (await plays(at)), [at, await seconds()]);
    // It's Dolby Digital, which Chrome has no decoder for.
    const heard = () => p.eval(`${video}.webkitAudioDecodedByteCount`);
    const before = await heard();
    ok('Marquee decodes it, so the server has nothing to convert', (await until(async () => (await heard()) > before)) && !converted.length, converted);
    await shut();
  },

  async 'a smaller version'() {
    await filmPlays();
    const at = await seconds();
    await panel('Video');
    await click('.sheet .row-btn', 'Quality');
    await see('.sheet .opt', '360p');
    const sizes = await p.eval(`[...document.querySelectorAll('.sheet .opt-main')].map((x) => x.innerText)`);
    ok('the sizes there are for it', sizes.join() === 'Auto,Original,480p,360p', sizes);
    await shot('quality');
    await click('.sheet .opt', '360p');
    ok('the server makes it', await until(async () => (await state()).quality.now?.height === 360 && (await p.eval(`${video}.videoHeight`)) <= 360, 40_000), await p.eval(`${video}.videoHeight`));
    ok('and it goes on from the same place', await plays(at, 40_000), [at, await seconds()]);
    await click('.sheet .opt', 'Auto');
    ok('back to the file as it is', await until(async () => !(await state()).quality.now && (await p.eval(`${video}.videoHeight`)) === 720, 40_000));
    await shut();
  },

  async 'going somewhere else in it'() {
    await filmPlays();
    await p.eval(`window.marquee.overlay.cmd({ type: 'seek', to: 200 }), true`);
    ok('it plays there', await plays(200), await seconds());
    await sleep(1500);
    const at = await seconds();
    ok('it closes', await close());
    ok('its page says how much is left', await see('.detail .btn.primary', 'Resume'));
    await home();
    ok('and Home goes on with it', await row_is('Northbound'), await cards());
    await shot('continue');
    await click('.card', 'Northbound, ');
    ok('from there', await plays(at - 3), [at, await seconds()]);
    await close();
  },

  async 'one browsers can’t play'() {
    await title('Paper Lanterns');
    await click('.detail .btn.primary', 'Play');
    ok('it plays: the server converts it', await plays(0, 45_000), await p.eval(`[${video}.videoWidth, ${video}.videoHeight]`));
    await p.eval(`window.marquee.overlay.cmd({ type: 'seek', to: 120 }), true`);
    ok('further on as well', await plays(120, 45_000), await seconds());
    await close();
  },

  async 'a show'() {
    await title('Harbor Lights', 'Shows');
    ok('its episodes', (await see('main', 'Fog Bank')) && (await see('main', 'The Keeper')));
    await sleep(500);
    await shot('show');
    await click('.detail .btn.primary', 'Play S1 · E1');
    ok('the first one plays', (await plays()) && (await state()).subtitle === 'S1 · E1 · Fog Bank', (await state()).subtitle);
    await key('n');
    ok('and the next one', (await until(async () => (await state()).subtitle === 'S1 · E2 · Low Water', 15_000)) && (await plays()), (await state()).subtitle);
    await p.eval(`window.marquee.overlay.cmd({ type: 'seek', to: 326 }), true`);
    ok('at its end the one after that is offered, and plays', (await until(async () => (await state()).subtitle === 'S1 · E3 · The Keeper', 30_000)) && (await plays()), (await state()).subtitle);
    await close();
  },

  async 'Continue Watching lets go'() {
    await home();
    ok('what was stopped halfway, newest first, then the next episode of the show', await row_is('Paper Lanterns', 'Northbound', 'Harbor Lights'), await cards());
    const take = async (name) => {
      await sleep(600); // cards that change places are still on their way
      await click('.card', name, { button: 'right' });
      await click('.menu [role=menuitem]', 'Remove from Continue Watching');
    };
    await take('Paper Lanterns, ');
    ok('taken out, it’s gone, and a message says how it comes back', (await row_is('Northbound', 'Harbor Lights')) && (await see('.toast', 'Removed until you play it again')), await cards());
    await shot('taken-out');
    await take('Harbor Lights, S');
    ok('a show too', await row_is('Northbound'), await cards());
    await sleep(800);
    // Without what Home kept from last time.
    await p.eval(`Object.keys(sessionStorage).filter((k) => k.startsWith('marquee.last.')).forEach((k) => sessionStorage.removeItem(k)), location.reload(), true`);
    await sleep(500);
    ok('the server remembers', await row_is('Northbound'), await cards());
    // Played again from its page.
    await title('Paper Lanterns');
    await click('.detail .btn.primary', 'Resume');
    ok('it still knows where it was', await plays(118, 45_000), await seconds());
    await close();
    await home();
    ok('and played again it’s back', await row_is('Paper Lanterns', 'Northbound'), await cards());
  },

  async 'search, favorites and a library'() {
    await click('.nav button, .nav a', 'Search');
    await see('input[type=search], .search input');
    await sleep(300);
    await p.type('fog');
    ok('an episode is found', await see('.card, .result', 'Fog Bank'), await p.eval(`(${MAIN}).innerText.slice(0, 200)`));
    await home();
    await click('.nav button, .nav a', 'Movies');
    ok('the library', (await see('.card', 'Northbound')) && (await see('.card', 'The Quiet Orchard')));
    await click('.card', 'The Quiet Orchard', { button: 'right' });
    await click('.menu [role=menuitem]', 'Add to Favorites');
    await click('.nav button, .nav a', 'Favorites');
    ok('a favorite is kept', await see('.card', 'The Quiet Orchard'));
    await shot('favorites');
  },
};

try {
  await open();
  await p.send('Network.enable');
  p.on('Network.responseReceived', ({ response }) => {
    const { pathname } = new URL(response.url);
    if (response.status >= 400) refused.push(`${response.status} ${pathname}`);
    if (pathname.endsWith('.m3u8')) converted.push(pathname);
  });
  const only = process.argv[2];
  for (const [name, check] of Object.entries(checks)) {
    if (only && !name.includes(only) && name !== 'signing in') continue;
    say(`\n${name}`);
    try {
      await check();
    } catch (e) {
      ok('it went to its end', false, e.message);
      await shot('failed').catch(() => undefined);
      // The next one starts from Home.
      await p.eval(`window.marquee.player.stop(), location.assign('${WEB}'), true`).catch(() => undefined);
      await sleep(1500);
    }
  }
  say('');
  ok('nothing went wrong in the page', !errors.length, errors);
  // Before 10.10 there are no intros to ask for; the wrong password was one.
  const odd = refused.filter((r) => !/^404 \/MediaSegments|^401 \/Users\/AuthenticateByName/.test(r));
  ok('the server had an answer for everything', !odd.length, odd);
} catch (e) {
  ok('the check itself', false, e.stack);
}
await stopAll();
finish();
