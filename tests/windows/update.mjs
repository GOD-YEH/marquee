// Installs an older, released Marquee, lets it update itself to the one built here, as the copies
// people have will, and uses what comes out of that, its own updates too. Then the portable version, and uninstalling.
// It installs for real and uses Marquee's usual profile, so it only runs on a machine nobody uses
// (.github/workflows/windows.yml).
//
//   npm run build; npx electron-builder --publish never "-c.extraMetadata.version=99.0.0"
//   gh release download --pattern "Marquee-Setup-*.exe" --dir last
//   node tests/windows/update.mjs last
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { appGone, appWindow, begin, closeWindow, controlsWindow, errors, finish, key, mpvWindows, ok, page, pipes, ROOT, say, screen, SERVER, sleep, startApp, startLine, startServer, stopAll, until } from './app.mjs';

if (!process.env.CI) {
  console.error('This installs Marquee on this computer and removes it again, with its settings. Set CI=1 if that’s what you want.');
  process.exit(1);
}
const BUILT = path.join(ROOT, 'release');
const NEW = /^version: (.+)$/m.exec(fs.readFileSync(path.join(BUILT, 'latest.yml'), 'utf8'))[1];
const last = path.resolve(process.argv[2] ?? 'last');
const setup = path.join(last, fs.readdirSync(last).find((f) => /^Marquee-Setup-.*\.exe$/.test(f)));

const installed = () => ['marquee', 'Marquee'].map((n) => path.join(process.env.LOCALAPPDATA, 'Programs', n, 'Marquee.exe')).find((f) => fs.existsSync(f));
const versionOf = (exe) => execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Item '${exe}').VersionInfo.ProductVersion`]).toString().trim().replace(/\.0$/, (m, i, s) => (s.split('.').length > 3 ? '' : m));
const took = async (run) => {
  const t = Date.now();
  await run();
  return `${((Date.now() - t) / 1000).toFixed(0)} s`;
};

begin();
let feed;
/** What the updates say they are, instead of their version. */
let later;
try {
  await startServer();
  await startLine();

  say('\nthe last release');
  const time = await took(() => execFileSync(setup, ['/S']));
  const exe = installed();
  if (!ok('it installs', exe, time)) throw new Error('It didn’t install.');
  const old = versionOf(exe);
  say(`     Marquee ${old}`);
  // Its updates come from here instead of GitHub.
  feed = http.createServer((req, res) => {
    const file = path.join(BUILT, path.basename(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    if (later && file.endsWith('latest.yml')) return res.end(fs.readFileSync(file, 'utf8').replace(/^version: .+$/m, `version: ${later}`));
    const size = fs.statSync(file).size;
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    const [start, end] = range ? [Number(range[1]), Number(range[2] || size - 1)] : [0, size - 1];
    res.writeHead(range ? 206 : 200, { 'Content-Length': end - start + 1, ...(range && { 'Content-Range': `bytes ${start}-${end}/${size}` }) });
    fs.createReadStream(file, { start, end }).pipe(res);
  });
  await new Promise((ready) => feed.listen(8099, '127.0.0.1', ready));
  const fromHere = (exe) => fs.writeFileSync(path.join(path.dirname(exe), 'resources', 'app-update.yml'), 'provider: generic\nurl: http://127.0.0.1:8099\nupdaterCacheDirName: marquee-updater\n');
  fromHere(exe);
  let app = await startApp({ exe, profile: null });
  // Signed in, with something set, as someone who has used it.
  const who = await (await fetch(`http://${SERVER}/Users/AuthenticateByName`, { method: 'POST', body: JSON.stringify({ Username: 'tester', Pw: 'test' }) })).json();
  await app.eval(`window.marquee.session.set(${JSON.stringify({ server: `http://${SERVER}`, token: who.AccessToken, userId: who.User.Id, userName: who.User.Name })})`);
  await app.eval(`window.marquee.settings.set({ pictureMode: 'vivid', upscaling: false }).then(() => true)`);
  await app.eval('location.reload()');
  await sleep(4000);
  await screen('before');

  say('\nits update');
  void app.eval('window.marquee.update.check()').catch(() => undefined);
  const got = await took(() => until(() => app.eval(`window.marquee.update.get().then((s) => s.status === 'ready')`), 180_000, 500));
  const state = await app.eval('window.marquee.update.get()');
  ok('it finds this version and fetches it', state.status === 'ready' && state.version === NEW, [state, got]);
  await sleep(500);
  await screen('update-ready');
  await app.eval('window.marquee.update.install()');
  ok('it closes to install it', await until(() => appGone(), 15_000));
  const again = await took(() => until(appWindow, 120_000, 500));
  ok('Marquee opens again by itself', appWindow(), again);
  ok('as this version', versionOf(installed()) === NEW, [old, versionOf(installed())]);
  await sleep(4000);
  await screen('after');
  closeWindow(appWindow());
  ok('it closes', await until(() => !appWindow(), 10_000));
  await sleep(1500);

  say('\nthe updated one');
  // These machines have no sound card.
  const conf = path.join(path.dirname(installed()), 'resources', 'mpv', 'mpv.conf');
  fs.writeFileSync(conf, `ao=null\n${fs.readFileSync(conf, 'utf8')}`); // above its profiles
  app = await startApp({ exe: installed(), profile: null });
  ok('still signed in', await app.until(`!!document.querySelector('.hero-body.on .btn.primary')`, 20_000));
  const s = await app.eval('window.marquee.settings.get()');
  ok('with its settings', s.pictureMode === 'vivid' && s.upscaling === false, { pictureMode: s.pictureMode, upscaling: s.upscaling });
  ok('and its own mpv', s.mpvFound?.includes('resources'), s.mpvFound);
  await sleep(2000);
  await screen('home');
  const pressed = Date.now();
  await app.click('.hero-body.on .btn.primary');
  const controls = await page((url) => url.includes('#overlay'), 30_000);
  const there = await until(() => controlsWindow() && Date.now() - pressed, 30_000, 15);
  const plays = await until(async () => ((x) => !x.loading && !x.opening && x.position > 1 && x)(await controls.eval('window.marquee.overlay.getState()')), 30_000);
  ok('a video plays, in the mode set before', plays && plays.pictureMode?.mode === 'vivid', plays && { position: plays.position, mode: plays.pictureMode, glass: plays.glass, controls: `after ${there} ms`, picture: `after ${Date.now() - pressed} ms` });
  await sleep(1000);
  await screen('playing');
  await key('q');
  ok('and closes', await until(() => !mpvWindows().length && !pipes().length, 8000));
  ok('nothing went wrong in the pages', !errors.length, errors);

  say('\nits own updates');
  const update = () => app.eval('window.marquee.update.get()');
  void app.eval('window.marquee.update.check()').catch(() => undefined);
  ok('it asks GitHub, which has nothing later', await until(async () => (await update()).status === 'latest', 30_000, 250), await update());
  closeWindow(appWindow());
  await until(() => !appWindow(), 10_000);
  await sleep(1500);
  // The same installer, said to be a later version.
  later = '99.0.1';
  fromHere(installed());
  app = await startApp({ exe: installed(), profile: null });
  await sleep(2000);
  void app.eval('window.marquee.update.check()').catch(() => undefined);
  ok('it finds a later one and fetches it', await until(async () => ((s) => s.status === 'ready' && s.version === later)(await update()), 120_000, 500), await update());
  await app.eval('window.marquee.update.install()');
  ok('it closes to install it', await until(() => appGone(), 15_000));
  ok('and opens again by itself', await until(appWindow, 120_000, 500));
  await sleep(3000);
  await screen('after-its-own');
  closeWindow(appWindow());
  await until(() => !appWindow(), 10_000);
  await sleep(1500);

  say('\nuninstalling');
  const dir = path.dirname(installed());
  execFileSync(path.join(dir, fs.readdirSync(dir).find((f) => /^Uninstall .*\.exe$/.test(f))), ['/S']);
  ok('it goes', await until(() => !installed(), 60_000, 500), fs.existsSync(dir) ? fs.readdirSync(dir) : '');

  say('\nthe portable version');
  const t = Date.now();
  app = await startApp({ exe: path.join(BUILT, fs.readdirSync(BUILT).find((f) => /^Marquee-Portable-.*\.exe$/.test(f))), profile: null });
  ok('it opens', await app.until(`!!document.querySelector('.nav, .login')`, 20_000), `${((Date.now() - t) / 1000).toFixed(1)} s`);
  await sleep(2500);
  await screen('portable');
  closeWindow(appWindow());
  ok('and closes', await until(() => !appWindow(), 10_000));
} catch (e) {
  ok('it went to the end', false, e.stack);
  await screen('failed');
} finally {
  await sleep(1000);
  feed?.close();
  await stopAll();
}
finish();
