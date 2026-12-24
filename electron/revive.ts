import type { BrowserWindow } from 'electron';

/**
 * Opens a window's page again when it has stopped (a crash) or hangs. For the player's controls: without them a video
 * can't be paused, moved or closed any more. `wanted`: whether they're still needed.
 */
export function revive(w: BrowserWindow, wanted: () => boolean = () => true) {
  const page = w.webContents;
  page.on('unresponsive', () => page.forcefullyCrashRenderer());
  page.on('render-process-gone', (_e, { reason, exitCode }) => {
    if (reason === 'clean-exit' || w.isDestroyed() || !wanted()) return;
    console.error('The player’s controls stopped:', reason, exitCode);
    page.reload();
  });
}
