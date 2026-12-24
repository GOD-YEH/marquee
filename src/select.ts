// Choosing several in a list (docs/STANDARDS.md §4, "Choosing several"): episodes to download, downloads to remove.
// What a press, a group and a stretch choose is in electron/downloadRules.ts, the bar in components/SelectBar.tsx.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { pressed, stretch } from '../electron/downloadRules';
import { useShown } from './ctx';
import { HAS_DOWNLOADS } from './downloads';
import { motionToken } from './motion';
import { isMenuKey, useMenuPress } from './press';
import { notify } from './toast';

export interface Selecting {
  /** Starts choosing, with this one chosen already if there's one. */
  begin: (id?: string) => void;
  end: () => void;
  /** A press on one of them. `through`: with everything from the one pressed before it. */
  press: (id: string, through?: boolean) => void;
  /** A press on a group: all of it, or none when all of it was chosen. */
  group: (ids: string[]) => void;
  all: () => void;
}

/**
 * What's chosen in a list, or null while nothing is being chosen; and what changes that, which stays the same object for
 * as long as the list is there. `ids`: what can be chosen in it, in order. It ends when its screen is left.
 */
export function useSelection(ids: string[]): [ReadonlySet<string> | null, Selecting] {
  const shown = useShown();
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);
  const list = useRef(ids);
  const last = useRef<string>();
  useLayoutEffect(() => {
    list.current = ids;
  });
  useEffect(() => {
    if (!shown) setChosen(null);
  }, [shown]);
  const change = useCallback((to: (was: ReadonlySet<string>) => ReadonlySet<string>) => setChosen((was) => was && to(was)), []);
  const does = useMemo<Selecting>(
    () => ({
      begin: (id) => {
        last.current = id;
        setChosen(new Set(id ? [id] : []));
      },
      end: () => setChosen(null),
      press: (id, through) => {
        const from = last.current;
        last.current = id;
        change((was) => (through ? new Set([...was, ...stretch(list.current, from, id)]) : pressed(was, [id])));
      },
      group: (some) => change((was) => pressed(was, some)),
      all: () => change((was) => new Set([...was, ...list.current])),
    }),
    [change],
  );
  return [shown ? chosen : null, does];
}

const MAC = typeof document !== 'undefined' && document.documentElement.classList.contains('platform-mac');
/** The key that goes with a click to choose one more, as in the computer's own lists: ⌘ on a Mac, else Ctrl. */
export const alsoKey = (e: { metaKey: boolean; ctrlKey: boolean }) => (MAC ? e.metaKey : e.ctrlKey);

/** Says what was done with them, once the bar is out of the message's way. */
export const sayAfter = (...what: Parameters<typeof notify>) => void window.setTimeout(() => notify(...what), motionToken('--t-fast'));

/**
 * What a row does in a list that several can be chosen in: it opens and has a menu, and while choosing it's chosen or not.
 * `chosen` is undefined until then. `can`: it's one of those there are to choose.
 */
export function useRow<E extends HTMLElement>({
  id,
  chosen,
  can,
  does,
  open,
  menu,
}: {
  id: string;
  chosen?: boolean;
  can: boolean;
  does: Selecting;
  /** `at`: where it was clicked; nowhere when that was done with the keyboard. */
  open: (row: E, at?: { x: number; y: number }) => void;
  /** Without a place, it's asked for with the keyboard. */
  menu: (row: E, at?: { x: number; y: number }) => void;
}) {
  const row = useRef<E>(null);
  const choosing = chosen !== undefined;
  const press = (through: boolean) => can && does.press(id, through);
  const held = useMenuPress(
    (x, y) => choosing || menu(row.current!, { x, y }),
    (x, y) => (choosing ? press(true) : menu(row.current!, { x, y })),
  );
  return {
    ...held,
    ref: row,
    tabIndex: choosing && !can ? -1 : 0,
    role: choosing ? 'checkbox' : 'button',
    'aria-checked': choosing ? chosen : undefined,
    'aria-disabled': (choosing && !can) || undefined,
    'aria-haspopup': choosing ? undefined : ('menu' as const),
    onClick: (e: React.MouseEvent<E>) => {
      if (choosing) press(e.shiftKey);
      else if (HAS_DOWNLOADS && can && alsoKey(e)) does.begin(id);
      else open(e.currentTarget, { x: e.clientX, y: e.clientY });
    },
    onKeyDown: (e: React.KeyboardEvent<E>) => {
      if (isMenuKey(e)) choosing || menu(e.currentTarget);
      else if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
      else if (choosing) press(e.shiftKey);
      else open(e.currentTarget);
      e.preventDefault();
    },
  };
}
