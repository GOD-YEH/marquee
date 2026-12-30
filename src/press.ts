// Opening the actions menu of something in a list (docs/STANDARDS.md §4): a right-click, the Menu key or
// Shift+F10, or holding a finger on it.
import { useRef } from 'react';

/** How long a finger rests before the menu opens, and how far it may move meanwhile. */
const HOLD_MS = 450;
const SLOP = 8;

/** Handlers for the element; `open` gets the point in the window to open the menu at. `held`: what a finger resting on it does instead. */
export function useMenuPress(open: (x: number, y: number) => void, held = open) {
  const hold = useRef<{ timer: number; x: number; y: number }>();
  /** The menu opened under this finger: lifting it isn't a click as well. */
  const opened = useRef(false);
  /** The button in it that was pressed. Slipping off that one before letting go is no click on what it's in. */
  const pressed = useRef<Element | null>(null);
  const cancel = () => {
    window.clearTimeout(hold.current?.timer);
    hold.current = undefined;
  };
  return {
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      cancel();
      if (opened.current) return; // the same finger, from a browser that has its own long press
      open(e.clientX, e.clientY);
    },
    onPointerDown: (e: React.PointerEvent) => {
      opened.current = false;
      const button = (e.target as Element).closest('button');
      pressed.current = button === e.currentTarget ? null : button;
      if (e.pointerType !== 'touch' || !e.isPrimary) return;
      const { clientX: x, clientY: y } = e;
      cancel();
      hold.current = {
        x,
        y,
        timer: window.setTimeout(() => {
          hold.current = undefined;
          opened.current = true;
          held(x, y);
        }, HOLD_MS),
      };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const h = hold.current;
      if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > SLOP) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onClickCapture: (e: React.MouseEvent) => {
      const button = pressed.current;
      pressed.current = null;
      // Without a click count it was made by a key or a script, wherever the pointer was before.
      const slipped = !!button && e.detail > 0 && !button.contains(e.target as Node);
      if (!opened.current && !slipped) return;
      opened.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}

/** Whether this key press asks for the actions menu. */
export const isMenuKey = (e: React.KeyboardEvent) => e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10');
