import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { actionLabel, countLabel, type ACTS_ON, type Group } from '../../electron/downloadRules';
import { useExit } from '../motion';
import { alsoKey, type Selecting } from '../select';
import Either from './Either';
import { CheckIcon, CloseIcon, DownloadIcon, PauseIcon, SelectIcon, TrashIcon } from './Icons';
import { useMore } from './Row';

/** A second press this soon after the first was meant for the first: it doesn't say yes to what that asked. */
const TWICE_MS = 400;

/** What says whether one is chosen, on its picture. It's there all along, and shows while choosing. */
export const PickMark = () => (
  <span className="pick" aria-hidden="true">
    <CheckIcon size={14} />
  </span>
);

/** Starts choosing in `list`. Pressed with the keyboard, that goes to the first one there is to choose. */
export function SelectButton({ does, list, button }: { does: Selecting; list: RefObject<HTMLElement>; button: RefObject<HTMLButtonElement> }) {
  return (
    <button
      className="btn glass sm"
      ref={button}
      onClick={(e) => {
        flushSync(() => does.begin());
        if (!e.detail) list.current?.querySelector<HTMLElement>('[role="checkbox"]:not([aria-disabled])')?.focus();
      }}
    >
      <SelectIcon size={16} /> Select
    </button>
  );
}

/** What a press chooses several at once with: "Select", and then All, Watched, a show. */
export function Groups({ groups, chosen, onPress }: { groups: Group[]; chosen: ReadonlySet<string> | null; onPress: (ids: string[]) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const more = useMore(row, groups.length);
  const choosing = !!chosen;
  useLayoutEffect(() => {
    if (choosing) row.current!.scrollLeft = 0;
  }, [choosing]);
  return (
    <div className={`picks ${more.left ? 'more-left' : ''} ${more.right ? 'more-right' : ''}`} role="group" aria-label="Select" ref={row}>
      <span aria-hidden="true">Select</span>
      {groups.map(({ name, ids }) => {
        const on = !!chosen && ids.length > 0 && ids.every((id) => chosen.has(id));
        return (
          <button key={`${name} ${ids[0]}`} className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onPress(ids)}>
            {name}
          </button>
        );
      })}
    </div>
  );
}

type Name = keyof typeof ACTS_ON;
const ICONS: Record<Name, ReactNode> = {
  Download: <DownloadIcon size={16} />,
  Pause: <PauseIcon size={16} />,
  Resume: <DownloadIcon size={16} />,
  Remove: <TrashIcon size={16} />,
};

export interface BarAction {
  name: Name;
  /** How many of those chosen it's for. */
  of: number;
  run: () => void;
  /** It asks first: what's said under the question ("Frees 4.2 GB"). */
  asks?: string;
}

interface Bar {
  /** What's chosen here: "episode". */
  one: string;
  chosen: number;
  /** What goes with those chosen: how large they are, how much is free. */
  line: string;
  /** They're too large. */
  warn?: boolean;
  /** Which there are goes by the list and not by what's chosen, so none of them moves meanwhile. */
  actions: BarAction[];
}

/** What starts it, and has the focus again when the bar had it at the end. */
type From = RefObject<HTMLButtonElement>;

/**
 * The bar at the bottom of the window while several are being chosen (STANDARDS §4): how many, and what can be done with
 * them. It has the keys that go for all of them. `bar` is null when nothing is being chosen.
 */
export default function SelectBar({ bar, does, from }: { bar: Bar | null; does: Selecting; from: From }) {
  const { shown, leaving } = useExit(bar, '--t-fast');
  return shown ? createPortal(<BarItself {...shown} does={does} leaving={leaving} from={from} />, document.body) : null;
}

function BarItself({ one, chosen, line, warn, actions, does, leaving, from }: Bar & { does: Selecting; leaving: boolean; from: From }) {
  const ref = useRef<HTMLDivElement>(null);
  const question = useId();
  const remove = actions.find((a) => a.asks != null);
  /** When it was asked whether to remove them. */
  const [asked, setAsked] = useState<number>();
  const asking = asked != null && !!remove?.of;
  const has = (el: Element | null | undefined) => !!el && ref.current!.contains(el);
  const now = () => document.activeElement as HTMLElement | null;
  /** The row the keyboard came from, and what had it before the question. */
  const row = useRef<HTMLElement | null>(null);
  const before = useRef<HTMLElement | null>(null);

  const ask = () => {
    if (!remove?.of || asking) return;
    before.current = now();
    setAsked(performance.now());
  };
  const yes = () => {
    if (!asking || performance.now() - asked < TWICE_MS) return;
    setAsked(undefined);
    remove.run();
  };

  // The question has the keyboard while it's there, and gives it back.
  useEffect(() => {
    if (asking) ref.current!.querySelector<HTMLElement>('.yes')?.focus({ preventScroll: true });
    else if (has(now()) || now() === document.body) before.current?.focus({ preventScroll: true });
    before.current = asking ? before.current : null;
  }, [asking]);
  useEffect(() => {
    if (leaving && has(now())) from.current?.focus({ preventScroll: true });
  }, [leaving, from]);

  const onKey = (e: KeyboardEvent) => {
    const also = alsoKey(e) && !e.altKey && !e.shiftKey;
    if (e.key === 'Escape' || (e.key === 'Backspace' && !also)) {
      // Still held down: it has done its part.
      if (e.repeat) return true;
      if (asking) setAsked(undefined);
      else does.end();
    } else if (e.key === 'Delete' || e.key === 'Backspace') ask();
    else if (also && e.key.toLowerCase() === 'a') asking || does.all();
    else return false;
    return true;
  };
  const keys = useRef(onKey);
  keys.current = onKey;
  useEffect(() => {
    if (leaving) return;
    // Before the app sees it: Esc ends this, and doesn't go back a page as well (src/App.tsx).
    const first = (e: KeyboardEvent) => keys.current(e) && e.preventDefault();
    window.addEventListener('keydown', first, true);
    return () => window.removeEventListener('keydown', first, true);
  }, [leaving]);

  /** The arrow keys go along its buttons, and back to the row they came from. */
  const onArrow = (e: React.KeyboardEvent) => {
    const way = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: 0 }[e.key];
    if (way == null) return;
    e.preventDefault();
    const all = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')].filter((b) => !b.closest('.away'));
    const next = way ? all[all.indexOf(now()!) + way] : undefined;
    if (next || way < 1) (next ?? row.current)?.focus();
  };

  return (
    <div
      className={`select-bar glassy thick ${leaving ? 'leaving' : ''}`}
      role="toolbar"
      aria-label={`Selected ${one}s`}
      ref={ref}
      onKeyDown={onArrow}
      onFocus={(e) => {
        const was = e.relatedTarget as HTMLElement | null;
        if (was && !has(was)) row.current = was;
      }}
    >
      <button className="icon-btn" onClick={does.end} title="Stop Selecting (Esc)" aria-label="Stop Selecting">
        <CloseIcon size={18} />
      </button>
      <Either second={asking} className="select-now">
        <>
          <div className="select-words" role="status">
            <b>{chosen ? countLabel(chosen, one) : `Select ${one}s`}</b>
            {line && <span className={warn ? 'warn' : ''}>{line}</span>}
          </div>
          {actions.map((a) => (
            <button
              key={a.name}
              className={`btn keeps ${a.name === 'Download' ? 'primary' : 'glass'} ${a === remove ? 'danger' : ''}`}
              // As wide as with a number, so that what's beside it stays where it is.
              data-most={`${a.name} 88`}
              disabled={!a.of}
              onClick={a === remove ? ask : a.run}
            >
              <span>
                {ICONS[a.name]} {actionLabel(a.name, a.of, chosen)}
              </span>
            </button>
          ))}
        </>
        <>
          <div className="select-words" id={question}>
            <b>Remove {countLabel(remove?.of ?? 0, 'download')}?</b>
            {remove?.asks && <span>{remove.asks}</span>}
          </div>
          <button className="btn glass" onClick={() => setAsked(undefined)}>
            Cancel
          </button>
          <button className="btn danger yes" onClick={yes} aria-describedby={question}>
            {ICONS.Remove} Remove
          </button>
        </>
      </Either>
    </div>
  );
}
