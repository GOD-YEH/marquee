import React from 'react';
import { createRoot } from 'react-dom/client';
import ErrorBoundary from './components/ErrorBoundary';

// The player's transparent control window loads this same bundle at #overlay.
// Each side is loaded on demand so its CSS stays out of the other window.
const isOverlay = window.location.hash === '#overlay';
if (isOverlay) document.documentElement.classList.add('overlay-mode');
// Window buttons sit top-left on macOS and top-right elsewhere; the header makes room on the matching side.
document.documentElement.classList.add(/Mac OS X|Macintosh/.test(navigator.userAgent) ? 'platform-mac' : 'platform-other');

const root = createRoot(document.getElementById('root')!);
if (isOverlay) {
  import('./overlay/PlayerOverlay').then(({ default: PlayerOverlay }) =>
    root.render(
      <React.StrictMode>
        <PlayerOverlay />
      </React.StrictMode>,
    ),
  );
} else {
  import('./App').then(({ default: App }) =>
    root.render(
      <React.StrictMode>
        <ErrorBoundary title="Marquee hit a problem." className="boot" onRetry={() => location.reload()}>
          <App />
        </ErrorBoundary>
      </React.StrictMode>,
    ),
  );
}
