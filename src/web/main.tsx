// Entry point of the web version (web/index.html). Puts the browser bridge in
// place of Electron's window.marquee, then shows the same app as on desktop,
// with the browser player on top when a video plays. All of it is one file, so
// the page is there after one trip to the server.
import './start';
import './web.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';
import ErrorBoundary from '../components/ErrorBoundary';
import { engine } from './bridge';
import PlayerHost from './PlayerHost';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary title="Marquee hit a problem" className="boot" onRetry={() => location.reload()}>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
createRoot(document.getElementById('player')!).render(
  <React.StrictMode>
    <PlayerHost engine={engine} />
  </React.StrictMode>,
);
