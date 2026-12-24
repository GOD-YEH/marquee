// Windows: the player's window has no title bar, so that the picture goes up to its edge. What one is for is here
// (docs/STANDARDS.md §8): the strip along the top that moves the window, its three buttons, which come and go with
// the controls as they do on a Mac, and the edges it's sized by where Windows keeps none for it. The window itself is
// mpv's, under this one (electron/playerWindow.ts).
import { useRef, type PointerEvent, type ReactNode } from 'react';
import type { Grip, PlayerWindow } from '../../electron/types';
import type { usePictureTouch } from './touch';
import { cmd } from './bits';

/** How far the mouse goes with its button down before it has hold of the window. Less is a click. */
const SLOP = 4;

/** What makes something the window is taken hold of by. */
function useGrip() {
  const from = useRef<{ x: number; y: number }>();
  const over = () => (from.current = undefined);
  return (by: Grip) => ({
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button) return;
      from.current = { x: e.clientX, y: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: PointerEvent) => {
      if (!from.current || Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) < SLOP) return;
      over();
      // From here on Windows has the mouse, until its button is up.
      if (e.buttons & 1) cmd({ type: 'grab', by });
    },
    onPointerUp: over,
    onPointerCancel: over,
  });
}

/** Windows' own keys for a window. The controls get them, because they have the keyboard. Returns whether it was one. */
export function windowKey(e: KeyboardEvent): boolean {
  if (e.key === 'Meta') {
    // With an arrow it moves the window that's in front. That has to be mpv's then.
    cmd({ type: 'window', to: 'front' });
    return true;
  }
  if (!e.altKey || e.code !== 'Space') return false;
  e.preventDefault(); // or Windows shows the menu of the controls' own window
  cmd({ type: 'window', to: 'menu', byKey: true });
  return true;
}

/** The strip a title bar would be. A finger does what it does on the rest of the picture. */
export function WindowStrip({ touch }: { touch: ReturnType<typeof usePictureTouch> }) {
  const mouse = useGrip()('bar');
  const both = (name: keyof typeof mouse) => (e: PointerEvent) => (touch[name](e), mouse[name](e));
  return (
    <div
      className="ov-drag"
      onPointerDown={both('onPointerDown')}
      onPointerMove={both('onPointerMove')}
      onPointerUp={both('onPointerUp')}
      onPointerCancel={both('onPointerCancel')}
      onDoubleClick={() => cmd({ type: 'window', to: 'maximize' })}
      onContextMenu={() => cmd({ type: 'window', to: 'menu' })}
    />
  );
}

/** Windows' own signs: 10 px, in lines 1 px wide. */
const Sign = ({ children }: { children: ReactNode }) => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true">
    {children}
  </svg>
);

/** Its buttons, where and as the app's own window has them. Not for the Tab key, as Windows' own aren't. */
export function WindowButtons({ maximized }: PlayerWindow) {
  return (
    <div className="ov-win">
      <button tabIndex={-1} onClick={() => cmd({ type: 'window', to: 'minimize' })} title="Minimize">
        <Sign>
          <path d="M0 5.5h10" />
        </Sign>
      </button>
      <button tabIndex={-1} onClick={() => cmd({ type: 'window', to: 'maximize' })} title={maximized ? 'Restore' : 'Maximize'}>
        <Sign>
          {maximized ? (
            <>
              <rect x="0.5" y="2.5" width="7" height="7" rx="1.5" />
              <path d="M2.5.5H7A2.5 2.5 0 0 1 9.5 3v4.5" />
            </>
          ) : (
            <rect x="0.5" y="0.5" width="9" height="9" rx="1.5" />
          )}
        </Sign>
      </button>
      <button tabIndex={-1} className="close" onClick={() => cmd({ type: 'stop' })} title="Close">
        <Sign>
          <path d="m.35.35 9.3 9.3m0-9.3-9.3 9.3" />
        </Sign>
      </button>
    </div>
  );
}

/** Where the window is sized: along the top, and on the other sides too if Windows has no edge there. */
export function WindowEdges({ edged }: PlayerWindow) {
  const grip = useGrip();
  const sides: Grip[] = edged ? ['n', 'nw', 'ne'] : ['n', 'e', 's', 'w', 'nw', 'ne', 'se', 'sw'];
  return sides.map((by) => <div key={by} className={`ov-edge ${by}`} {...grip(by)} />);
}
