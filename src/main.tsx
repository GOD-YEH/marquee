import React, { useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import ErrorBoundary from './components/ErrorBoundary';

// The player's transparent control window loads this same bundle at #overlay.
// Each side is loaded on demand so its CSS stays out of the other window.
const isOverlay = window.location.hash === '#overlay';
if (isOverlay) document.documentElement.classList.add('overlay-mode');
// The Mac app's controls view (electron/macControls.ts) gets the preload's API under the Mac name;
// its controls talk to the main process exactly as the Windows overlay's do.
if (isOverlay && window.marqueeNative && !window.marquee) window.marquee = window.marqueeNative;
// Window buttons sit top-left on macOS and top-right elsewhere; the header makes room on the matching side.
document.documentElement.classList.toggle('platform-mac', /Mac OS X|Macintosh/.test(navigator.userAgent));

/**
 * The controls in a window of their own. The Mac keeps that window from one video to the next, and shows it with what was
 * on it last: so there's nothing on it in between, and every video has fresh controls.
 */
function ControlsWindow({ of: Controls }: { of: ComponentType }) {
  const [{ on, video }, set] = useState({ on: true, video: 0 });
  useEffect(() => window.marquee.overlay.onActive((on) => set((last) => ({ on, video: last.video + 1 }))), []);
  useEffect(() => {
    if (on) return;
    let raf = requestAnimationFrame(() => (raf = requestAnimationFrame(() => window.marquee.overlay.emptied())));
    return () => cancelAnimationFrame(raf);
  }, [on]);
  return on && <Controls key={video} />;
}

const root = createRoot(document.getElementById('root')!);
if (isOverlay) {
  import('./overlay/PlayerOverlay').then(({ default: PlayerOverlay }) =>
    root.render(
      <React.StrictMode>
        <ControlsWindow of={PlayerOverlay} />
      </React.StrictMode>,
    ),
  );
} else if (window.marqueeNative) {
  // macOS: video plays in this page with the web version's player (src/macPlayer.ts).
  Promise.all([import('./macPlayer'), import('./App'), import('./web/PlayerHost'), import('./web/web.css')]).then(
    async ([{ installMacPlayer }, { default: App }, { default: PlayerHost }]) => {
      const { engine, nativeControls } = await installMacPlayer(window.marqueeNative!);
      const player = document.body.appendChild(document.createElement('div'));
      root.render(
        <React.StrictMode>
          <ErrorBoundary title="Marquee hit a problem" className="boot" onRetry={() => location.reload()}>
            <App />
          </ErrorBoundary>
        </React.StrictMode>,
      );
      createRoot(player).render(
        <React.StrictMode>
          <PlayerHost engine={engine} controls={!nativeControls} />
        </React.StrictMode>,
      );
    },
  );
} else {
  import('./App').then(({ default: App }) =>
    root.render(
      <React.StrictMode>
        <ErrorBoundary title="Marquee hit a problem" className="boot" onRetry={() => location.reload()}>
          <App />
        </ErrorBoundary>
      </React.StrictMode>,
    ),
  );
}
