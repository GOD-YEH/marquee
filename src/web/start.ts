// What has to be there before any of the app's own modules runs: the first thing main.tsx imports.
import { engine, installBridge } from './bridge';
import { playerInHistory } from './routes';

installBridge();
playerInHistory(engine);

const html = document.documentElement;
// platform-web drops the desktop window-button spacing; platform-mac shows ⌘ in key hints.
html.classList.add('platform-web');
html.classList.toggle('platform-mac', /Mac OS X|Macintosh|iPhone|iPad/.test(navigator.userAgent));

// A part that only some videos need isn't there any more: the site has a newer version than this page, which gets it
// by loading again, once, unless a film is on. Without a connection it stays, and says that the video can't be played.
const RELOADED = 'marquee:reloaded';
window.addEventListener('vite:preloadError', async () => {
  const version = import.meta.url;
  const watching = () => !!document.querySelector('video')?.currentTime;
  if (watching() || sessionStorage.getItem(RELOADED) === version) return;
  const there = await fetch(location.href, { cache: 'no-store' }).then((r) => r.ok, () => false);
  if (!there || watching()) return;
  sessionStorage.setItem(RELOADED, version);
  location.reload();
});
