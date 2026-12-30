// On a phone, Back closes what's open on top (a menu, the player's settings) before it leaves the
// screen. Browsers that can say so (Chrome on Android) do; elsewhere Back is only the page's.
import { useEffect, useRef } from 'react';
import { IS_WEB } from './platform';

type Watcher = EventTarget & { destroy(): void };

/** While there's something `open`, the browser's Back gesture or button runs `close` instead of going back a page. */
export function useBackCloses(open: unknown, close: () => void) {
  const run = useRef(close);
  run.current = close;
  useEffect(() => {
    const CloseWatcher = (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher;
    if (!open || !IS_WEB || !CloseWatcher) return;
    const watcher = new CloseWatcher();
    watcher.addEventListener('close', () => run.current());
    return () => watcher.destroy();
  }, [open]);
}
