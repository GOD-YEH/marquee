// Entry point of the web version (web/index.html). Puts the browser bridge in
// place of Electron's window.marquee, then shows the same app as on desktop,
// with the browser player on top when a video plays.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { engine, installBridge } from './bridge';
import { playerInHistory } from './routes';
import ErrorBoundary from '../components/ErrorBoundary';
import './web.css';

installBridge();
playerInHistory(engine);

const html = document.documentElement;
// platform-web drops the desktop window-button spacing; platform-mac shows ⌘ in key hints.
html.classList.add('platform-web');
html.classList.toggle('platform-mac', /Mac OS X|Macintosh|iPhone|iPad/.test(navigator.userAgent));

Promise.all([import('../App'), import('./PlayerHost')]).then(([{ default: App }, { default: PlayerHost }]) => {
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary title="Marquee hit a problem." className="boot" onRetry={() => location.reload()}>
        <App />
      </ErrorBoundary>
    </React.StrictMode>,
  );
  createRoot(document.getElementById('player')!).render(
    <React.StrictMode>
      <PlayerHost engine={engine} />
    </React.StrictMode>,
  );
});
