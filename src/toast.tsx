// Short messages at the bottom of the window (docs/STANDARDS.md §4): one at a time, gone by
// themselves, or at a click. One with something to do about it waits for an answer.
import { useEffect, useSyncExternalStore } from 'react';
import { AlertIcon, CloseIcon } from './components/Icons';
import { useExit, whenStill } from './motion';

type Kind = 'info' | 'error';
type Action = { label: string; run: () => void };
type Msg = { id: number; text: string; kind: Kind; action?: Action };

const STAY_MS: Record<Kind, number> = { info: 3500, error: 7000 };

let current: Msg | null = null;
let count = 0;
const listeners = new Set<() => void>();
let unwait: (() => void) | undefined;
const set = (m: Msg | null) => {
  unwait?.();
  const put = () => {
    current = m;
    listeners.forEach((l) => l());
  };
  // One that came up during a page change would move along with the page.
  if (m) unwait = whenStill(put);
  else put();
};

/** One sentence goes without its full stop, as a heading does. Two or more keep theirs. */
const plain = (text: string) => (/[.!?…]\s/.test(text) ? text : text.replace(/([^.])\.$/, '$1'));
/** Shows a short message at the bottom of the window. With an action it stays until it's answered. */
export const notify = (text: string, kind: Kind = 'info', action?: Action) => set({ id: ++count, text: plain(text), kind, action });
export const clearToast = () => set(null);

export default function Toast() {
  const now = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
  const { shown, leaving } = useExit(now, '--t-fast');
  useEffect(() => {
    if (!now || now.action) return;
    const t = window.setTimeout(clearToast, STAY_MS[now.kind]);
    return () => window.clearTimeout(t);
  }, [now]);
  if (!shown) return null;
  const { action } = shown;
  const look = `toast glassy thick ${leaving ? 'leaving' : ''}`;
  const bad = shown.kind === 'error';
  const role = bad ? 'alert' : 'status';
  if (action)
    return (
      <div key={shown.id} className={`${look} asks`} role={role}>
        {bad && <AlertIcon size={20} />}
        <span>{shown.text}</span>
        <button
          className="btn glass sm"
          onClick={() => {
            clearToast();
            action.run();
          }}
        >
          {action.label}
        </button>
        <button className="icon-btn" onClick={clearToast} title="Dismiss" aria-label="Dismiss">
          <CloseIcon size={16} />
        </button>
      </div>
    );
  return (
    <div key={shown.id} className={look} role={role} title="Dismiss" onClick={clearToast}>
      {bad && <AlertIcon size={20} />}
      <span>{shown.text}</span>
    </div>
  );
}
