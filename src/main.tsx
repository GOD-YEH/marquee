import React from 'react';
import { createRoot } from 'react-dom/client';

// The player's transparent control window loads this same bundle at #overlay.
// Each side is loaded on demand so its CSS stays out of the other window.
const isOverlay = window.location.hash === '#overlay';
if (isOverlay) document.documentElement.classList.add('overlay-mode');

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
        <App />
      </React.StrictMode>,
    ),
  );
}
